import { Prisma, type AuditEvent } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { AuditFilter, AuditRepository } from "../../application/ports";
import type { AuditSummary } from "../../domain/audit-summary";

const NEWEST_FIRST = [{ createdAt: "desc" as const }, { id: "desc" as const }];

const toWhere = (filter: AuditFilter): Prisma.AuditEventWhereInput => ({
  createdAt: { gte: filter.since, lte: filter.until },
  ...(filter.actor ? { actorId: { contains: filter.actor, mode: "insensitive" } } : {}),
  ...(filter.resource ? { OR: [
    { resourceType: { contains: filter.resource, mode: "insensitive" } },
    { resourceId: { contains: filter.resource, mode: "insensitive" } },
  ] } : {}),
});

const toRecord = (row: AuditEvent) => ({ ...row, summary: row.summary as AuditSummary });

/** Prisma audit repository，僅持久化 application layer 已縮減的摘要。 */
export const createAuditRepository = (db: Prisma.TransactionClient): AuditRepository => ({
  create: (input) => db.auditEvent.create({
    data: { ...input, summary: input.summary as Prisma.InputJsonValue },
  }),
  async deleteBefore(cutoff) {
    const result = await db.auditEvent.deleteMany({ where: { createdAt: { lt: cutoff } } });
    return result.count;
  },
  async listPage(input) {
    const where = toWhere(input);
    const [total, rows] = await Promise.all([
      db.auditEvent.count({ where }),
      db.auditEvent.findMany({ where, skip: input.skip, take: input.take, orderBy: NEWEST_FIRST }),
    ]);
    return { total, items: rows.map(toRecord) };
  },
  count: (filter) => db.auditEvent.count({ where: toWhere(filter) }),
  async listAfter(filter, after, take) {
    // 時間上界獨立成條件，讓 createdAt 索引能直接定位續讀位置
    const cursor: Prisma.AuditEventWhereInput = after
      ? { createdAt: { lte: after.createdAt }, OR: [{ createdAt: { lt: after.createdAt } }, { id: { lt: after.id } }] }
      : {};
    const rows = await db.auditEvent.findMany({ where: { AND: [toWhere(filter), cursor] }, take, orderBy: NEWEST_FIRST });
    return rows.map(toRecord);
  },
});

export const auditRepositoryPrisma = createAuditRepository(prisma);
