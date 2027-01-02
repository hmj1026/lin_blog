import type { ContentRevisionKind, Prisma } from "@prisma/client";
import type { RevisionContext } from "../../application/ports";
import type { MergeSnapshot } from "../../domain/merge";
import { REVISION_LIMIT, changedFields, toSnapshot, type RevisionResource } from "../../domain/revision";

type Tx = Prisma.TransactionClient;
type Target = { resource: RevisionResource; id: string };

/** 同一項目的變更依序執行，讓「變更前的內容」正確，且不會同時超過保留上限。 */
export async function lockRevisions(tx: Tx, { resource, id }: Target): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`revision:${resource}:${id}`}, 0))`;
}

/** 目前內容的版本：最新一筆變更紀錄的 id，沒有紀錄時為 0。 */
export async function latestRevisionId(tx: Tx, { resource, id }: Target): Promise<number> {
  const latest = await tx.contentRevision.findFirst({
    where: { resourceType: resource, resourceId: id }, orderBy: { id: "desc" }, select: { id: true },
  });
  return latest?.id ?? 0;
}

async function append(tx: Tx, target: Target, kind: ContentRevisionKind, snapshot: object, actorId: string | null) {
  const where = { resourceType: target.resource, resourceId: target.id };
  await tx.contentRevision.create({ data: { ...where, kind, snapshot: snapshot as Prisma.InputJsonValue, actorId } });
  const oldestKept = await tx.contentRevision.findFirst({
    where, orderBy: { id: "desc" }, skip: REVISION_LIMIT - 1, select: { id: true },
  });
  if (oldestKept) await tx.contentRevision.deleteMany({ where: { ...where, id: { lt: oldestKept.id } } });
}

/** 呼叫端已鎖定項目；即使內容未改，狀態變更也須保留公開前版本。 */
export async function recordToolVersion(tx: Tx, id: string, snapshot: object, actorId: string | null, kind: "UPDATE" | "RESTORE") {
  await append(tx, { resource: "tool", id }, kind, snapshot, actorId);
}

/**
 * 在呼叫端的交易內執行變更，並保留變更前的內容；內容沒有變化就不留紀錄。
 * `read` 須以同一個交易讀取目前內容；項目不存在時回傳 null，由 `write` 決定如何處理。
 */
export async function withRevision<T>(
  tx: Tx,
  target: Target & RevisionContext,
  read: () => Promise<object | null>,
  write: () => Promise<T>
): Promise<T> {
  await lockRevisions(tx, target);
  const before = await read();
  const result = await write();
  const after = before && (await read());
  if (!before || !after) return result;
  const snapshot = toSnapshot(target.resource, before);
  if (changedFields(target.resource, snapshot, toSnapshot(target.resource, after)).length > 0) {
    await append(tx, target, target.kind ?? "UPDATE", snapshot, target.actorId);
  }
  return result;
}

type MergeResource = "category" | "tag";

/** 記錄在來源項目上；須先以 `lockRevisions` 鎖定來源。 */
export async function recordMerge(tx: Tx, resource: MergeResource, sourceId: string, merge: MergeSnapshot, actorId: string | null) {
  await append(tx, { resource, id: sourceId }, "MERGE", merge, actorId);
}

/** 找出仍可撤銷的合併，以來源識別碼為鍵；沒有合併過、之後復原過或紀錄已移除的項目不在結果中。 */
export async function findUndoableMerges(
  tx: Tx,
  resource: MergeResource,
  sources: Array<{ id: string; deletedAt: Date | null }>
): Promise<Map<string, MergeSnapshot>> {
  const deletedAt = new Map(sources.flatMap((source) => (source.deletedAt ? [[source.id, source.deletedAt.toISOString()] as const] : [])));
  if (deletedAt.size === 0) return new Map();
  const rows = await tx.contentRevision.findMany({
    where: { resourceType: resource, kind: "MERGE", resourceId: { in: [...deletedAt.keys()] } },
    select: { resourceId: true, snapshot: true },
  });
  return new Map(rows.flatMap(({ resourceId, snapshot }) => {
    const merge = snapshot as unknown as MergeSnapshot;
    return merge.deletedAt === deletedAt.get(resourceId) ? [[resourceId, merge] as const] : [];
  }));
}
