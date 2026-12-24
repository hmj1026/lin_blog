import type { Prisma } from "@prisma/client";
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
  if (!(await isActive(tx, resource, merge.targetId))) {
    throw conflict(`合併的目標${LABELS[resource]}已刪除或再次合併，請先復原目標或撤銷較晚的合併`);
  }
  return merge;
}

/** 鎖住受影響的文章後比對目前關聯，避免比對期間有人調整。 */
export async function planUndo(tx: Prisma.TransactionClient, relation: "categories" | "tags", sourceId: string, merge: MergeSnapshot) {
  const ids = merge.posts.map(({ id }) => id);
  await tx.$queryRaw`SELECT "id" FROM "Post" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;
  const posts = await tx.post.findMany({
    where: { id: { in: ids } },
    select: { id: true, categories: { select: { id: true } }, tags: { select: { id: true } } },
  });
  return planMergeUndo(sourceId, merge, new Map(posts.map((post) => [post.id, post[relation].map(({ id }) => id)])));
}
