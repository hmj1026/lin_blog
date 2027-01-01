import { draftFields, toolName } from "@/modules/tools/client";
import { Prisma, type AuditEvent } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { AuditFilter, AuditRepository } from "../../application/ports";
import { actionsOfLevel, type AuditLevel } from "../../domain/audit-actions";
import type { FoundTarget } from "../../domain/audit-resources";
import type { AuditSummary } from "../../domain/audit-summary";

const NEWEST_FIRST = [{ createdAt: "desc" as const }, { id: "desc" as const }];

/** 未登錄的動作視為中，因此中等級的條件是「不在高也不在低」。 */
const actionWhere = (level: AuditLevel): Prisma.StringFilter => level === "medium"
  ? { notIn: [...actionsOfLevel("high"), ...actionsOfLevel("low")] }
  : { in: actionsOfLevel(level) };

const toWhere = (filter: AuditFilter): Prisma.AuditEventWhereInput => ({
  createdAt: { gte: filter.since, lte: filter.until },
  ...(filter.actor ? { actorId: { contains: filter.actor, mode: "insensitive" } } : {}),
  ...(filter.type ? { resourceType: filter.type } : {}),
  ...(filter.level ? { action: actionWhere(filter.level) } : {}),
  ...(filter.resource ? { OR: [
    { resourceType: { contains: filter.resource, mode: "insensitive" } },
    { resourceId: { contains: filter.resource, mode: "insensitive" } },
  ] } : {}),
});

const toRecord = (row: AuditEvent) => ({ ...row, summary: row.summary as AuditSummary });

/** 依內容類型讀取對象名稱（含垃圾桶中的資料）；合作聯絡只確認存在，不讀訪客資料。 */
async function readTargets(db: Prisma.TransactionClient, type: string, ids: string[]): Promise<Array<FoundTarget & { id: string }>> {
  const where = { id: { in: ids } };
  const select = { id: true, name: true, deletedAt: true };
  const flag = <T extends { deletedAt: Date | null }>(rows: T[]) =>
    rows.map(({ deletedAt, ...row }) => ({ ...row, deleted: deletedAt !== null }));
  switch (type) {
    case "post":
      // 含已刪除：垃圾桶中的文章與案例仍要看得出是哪一篇
      return flag(await db.post.findMany({ where, select: { id: true, title: true, type: true, deletedAt: true } }))
        .map(({ id, title, type: kind, deleted }) => ({ id, name: title, kind, deleted }));
    case "tool":
      // 含已刪除：已刪除的工具仍要顯示名稱
      return flag(await db.tool.findMany({
        where, select: { id: true, content: true, deletedAt: true, draft: { select: { content: true } } },
      })).map(({ id, content, draft, deleted }) => ({
        id, name: toolName(draftFields(draft?.content).content ?? content), deleted,
      }));
    case "upload":
      // 含已刪除：已刪除的媒體仍要看得出是哪個檔案
      return flag(await db.upload.findMany({ where, select: { id: true, originalName: true, deletedAt: true } }))
        .map(({ id, originalName, deleted }) => ({ id, name: originalName, deleted }));
    case "contact-inquiry":
      // 含已刪除：只讀刪除狀態，用來標示已刪除的合作聯絡
      return flag(await db.contactInquiry.findMany({ where, select: { id: true, deletedAt: true } }));
    case "category":
      // 含已刪除：已刪除的分類仍要顯示名稱
      return flag(await db.category.findMany({ where, select }));
    case "tag":
      // 含已刪除：已刪除的標籤仍要顯示名稱
      return flag(await db.tag.findMany({ where, select }));
    case "industry":
      // 含已刪除：已刪除的產業仍要顯示名稱
      return flag(await db.industry.findMany({ where, select }));
    case "inquiry-type":
      // 含已刪除：已刪除的邀約類型仍要顯示名稱
      return flag(await db.inquiryType.findMany({ where, select }));
    case "role":
      // 含已刪除：已刪除的角色仍要顯示名稱
      return flag(await db.role.findMany({ where, select }));
    case "user":
      // 含已刪除：停用與登入失敗的紀錄仍要看得出是哪個帳號
      return flag(await db.user.findMany({ where, select }))
        .map(({ id, name, deleted }) => ({ id, name: name ?? undefined, deleted }));
    default: return [];
  }
}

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
  async summarizeActors(period) {
    const countBy = (where: Prisma.AuditEventWhereInput) =>
      db.auditEvent.groupBy({ by: ["actorId"], where, _count: { _all: true }, _max: { createdAt: true } });
    const [all, high] = await Promise.all([countBy(toWhere(period)), countBy(toWhere({ ...period, level: "high" }))]);
    const highCounts = new Map(high.map((row) => [row.actorId, row._count._all]));
    return all
      .flatMap(({ actorId, _count, _max }) => _max.createdAt
        ? [{ actorId, total: _count._all, high: highCounts.get(actorId) ?? 0, lastAt: _max.createdAt }] : [])
      .sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
  },
  async listActors(ids) {
    // 含已刪除：已停用的操作者仍要顯示姓名
    const users = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, deletedAt: true } });
    return users.map(({ id, name, deletedAt }) => ({ id, name, deleted: deletedAt !== null }));
  },
  async findTargets(targets) {
    const found = new Map<string, FoundTarget>();
    const idsByType = Map.groupBy(targets, ({ type }) => type);
    await Promise.all([...idsByType].map(async ([type, items]) => {
      const rows = await readTargets(db, type, [...new Set(items.map(({ id }) => id))]);
      for (const { id, ...target } of rows) found.set(`${type}:${id}`, target);
    }));
    return found;
  },
});

export const auditRepositoryPrisma = createAuditRepository(prisma);
