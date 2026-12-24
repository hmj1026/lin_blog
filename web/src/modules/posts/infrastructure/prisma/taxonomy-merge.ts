import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { conflict, notFoundError } from "@/lib/errors";
import { findUndoableMerges, planMergeUndo, type MergeSnapshot } from "@/modules/revisions/record";

type Resource = "category" | "tag";
type Source = { id: string; deletedAt: Date | null };
const LABELS: Record<Resource, string> = { category: "分類", tag: "標籤" };

function findNames(tx: Prisma.TransactionClient, resource: Resource, ids: string[]) {
  const query = { where: { id: { in: ids } }, select: { id: true, name: true } };
  return resource === "category" ? tx.category.findMany(query) : tx.tag.findMany(query);
}

function isActive(tx: Prisma.TransactionClient, resource: Resource, id: string) {
  const query = { where: { id, deletedAt: null } };
  return resource === "category" ? tx.category.count(query) : tx.tag.count(query);
}

/** 合併與撤銷須搬動大量文章，允許比預設 5 秒更久。 */
export const MERGE_TRANSACTION = { timeout: 20_000 };

const TABLES: Record<Resource, Prisma.Sql> = { category: Prisma.sql`"Category"`, tag: Prisma.sql`"Tag"` };

/** 依固定順序鎖住來源與目標，避免同時互相合併或目標在途中被刪除；鎖住後才可讀取狀態。 */
export async function lockItems(tx: Prisma.TransactionClient, resource: Resource, ids: string[]) {
  await tx.$queryRaw`SELECT "id" FROM ${TABLES[resource]} WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR NO KEY UPDATE`;
}

/** 鎖住文章，讓讀到的關聯在交易結束前不被編輯改變。 */
export async function lockPosts(tx: Prisma.TransactionClient, ids: string[]) {
  await tx.$queryRaw`SELECT "id" FROM "Post" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
}

/** 垃圾桶中仍可撤銷合併的項目，對應到合併目標的名稱。 */
export async function listMergeTargets(resource: Resource, items: Source[]): Promise<Map<string, string>> {
  const deleted = items.filter((item) => item.deletedAt);
  if (deleted.length === 0) return new Map();
  const merges = await findUndoableMerges(prisma, resource, deleted);
  const names = new Map((await findNames(prisma, resource, [...merges.values()].map(({ targetId }) => targetId))).map(({ id, name }) => [id, name]));
  return new Map([...merges].map(([id, { targetId }]) => [id, names.get(targetId) ?? ""]));
}

/** 取得要撤銷的合併；目標已刪除時拒絕，否則文章搬回後目標仍缺少應有的文章。 */
export async function assertMergeUndoable(tx: Prisma.TransactionClient, resource: Resource, source: Source | null): Promise<MergeSnapshot> {
  const merge = source && (await findUndoableMerges(tx, resource, [source])).get(source.id);
  if (!merge) throw notFoundError("找不到可撤銷的合併紀錄");
  await lockItems(tx, resource, [source.id, merge.targetId]);
  if (!(await isActive(tx, resource, merge.targetId))) {
    throw conflict(`合併的目標${LABELS[resource]}已刪除或再次合併，請先復原目標或撤銷較晚的合併`);
  }
  return merge;
}

/** 較晚的合併動過相同文章時拒絕，否則這些文章會被誤認為人工調整過而無法搬回。 */
async function assertNoLaterMerge(tx: Prisma.TransactionClient, resource: Resource, merge: MergeSnapshot) {
  const query = { where: { deletedAt: { gt: new Date(merge.deletedAt) } }, select: { id: true, name: true, deletedAt: true } };
  const deletedLater = resource === "category" ? await tx.category.findMany(query) : await tx.tag.findMany(query);
  const merges = await findUndoableMerges(tx, resource, deletedLater);
  const affected = new Set(merge.posts.map(({ id }) => id));
  const later = deletedLater.find(({ id }) => merges.get(id)?.posts.some((post) => affected.has(post.id)));
  if (later) throw conflict(`「${later.name}」之後的合併也調整了相同文章，請先撤銷該次合併`);
}

/** 鎖住受影響的文章後比對目前關聯，避免比對期間有人調整。 */
export async function planUndo(tx: Prisma.TransactionClient, resource: Resource, sourceId: string, merge: MergeSnapshot) {
  const relation = resource === "category" ? "categories" : "tags";
  const ids = merge.posts.map(({ id }) => id);
  await lockPosts(tx, ids);
  await assertNoLaterMerge(tx, resource, merge);
  const posts = await tx.post.findMany({
    where: { id: { in: ids } },
    select: { id: true, deletedAt: true, categories: { select: { id: true } }, tags: { select: { id: true } } },
  });
  const { moveBack, leaveTarget, skipped } = planMergeUndo(sourceId, merge, new Map(posts.map((post) => [post.id, post[relation].map(({ id }) => id)])));
  const active = new Set(posts.filter((post) => !post.deletedAt).map(({ id }) => id));
  const countActive = (postIds: string[]) => postIds.filter((id) => active.has(id)).length;
  return { moveBack, leaveTarget, movedPosts: countActive(moveBack), skippedPosts: countActive(skipped) };
}
