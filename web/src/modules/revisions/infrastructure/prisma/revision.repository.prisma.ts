import type { ContentRevision } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { RevisionRepository, RevisionSummary } from "../../application/ports";
import { REVISION_LIMIT, type Snapshot } from "../../domain/revision";

type Row = Pick<ContentRevision, "id" | "kind" | "actorId" | "createdAt">;

/** 帳號停用後仍顯示名稱，因此不排除已刪除的使用者。 */
async function withActors<T extends Row>(rows: T[]): Promise<Array<RevisionSummary & { row: T }>> {
  const ids = [...new Set(rows.flatMap((row) => row.actorId ?? []))];
  // 含已刪除：變更紀錄需顯示已停用操作者的名稱
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const names = new Map(users.map((user) => [user.id, user.name || user.email]));
  return rows.map((row) => ({
    row, id: row.id, kind: row.kind, createdAt: row.createdAt,
    actor: (row.actorId && names.get(row.actorId)) || null,
  }));
}

export const revisionRepositoryPrisma: RevisionRepository = {
  async list(resourceType, resourceId) {
    const rows = await prisma.contentRevision.findMany({
      where: { resourceType, resourceId },
      select: { id: true, kind: true, actorId: true, createdAt: true },
      orderBy: { id: "desc" },
      take: REVISION_LIMIT,
    });
    return (await withActors(rows)).map(({ id, kind, actor, createdAt }) => ({ id, kind, actor, createdAt }));
  },

  async get(resourceType, resourceId, id) {
    const row = await prisma.contentRevision.findFirst({ where: { id, resourceType, resourceId } });
    if (!row) return null;
    const [{ kind, actor, createdAt }] = await withActors([row]);
    return { id, kind, actor, createdAt, snapshot: row.snapshot as Snapshot };
  },
};
