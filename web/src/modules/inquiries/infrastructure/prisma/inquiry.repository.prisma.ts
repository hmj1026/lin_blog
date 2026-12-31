import { Prisma, type InquiryStatus as PrismaInquiryStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import type { InquiryFilter, InquiryRecord, InquiryRepository } from "../../application/ports";

const select = {
  id: true, submissionId: true, typeId: true, typeName: true, name: true, email: true, message: true, details: true, note: true,
  status: true, consentVersion: true, notifyStatus: true, createdAt: true, updatedAt: true, expiresAt: true, deletedAt: true,
} satisfies Prisma.ContactInquirySelect;

const archivedStatuses: PrismaInquiryStatus[] = ["ARCHIVED", "CLOSED"];

const detailsSchema = z.record(z.string(), z.string()).nullable();

function toInquiryRecord(row: Prisma.ContactInquiryGetPayload<{ select: typeof select }>): InquiryRecord {
  return { ...row, details: detailsSchema.parse(row.details), status: row.status === "CLOSED" ? "ARCHIVED" : row.status };
}

const newestFirst: Prisma.ContactInquiryOrderByWithRelationInput[] = [{ createdAt: "desc" }, { id: "desc" }];
const RETENTION_STATE_ID = "default";

/** 到期資料一律排除，不論是否已刪除或封存。 */
function toWhere({ now, status, typeId, deleted }: InquiryFilter): Prisma.ContactInquiryWhereInput {
  return {
    expiresAt: { gt: now }, deletedAt: deleted ? { not: null } : null, typeId,
    status: status === "ARCHIVED" ? { in: archivedStatuses } : status,
  };
}

export const inquiryRepositoryPrisma: InquiryRepository = {
  async existsSubmission(submissionId) {
    // 含已刪除：重複送出冪等檢查須涵蓋已刪除資料
    return (await prisma.contactInquiry.count({ where: { submissionId } })) > 0;
  },

  async create(input) {
    try {
      const { id } = await prisma.contactInquiry.create({ data: { ...input, details: input.details ?? Prisma.DbNull }, select: { id: true } });
      return { status: "created", id };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { status: "duplicate" };
      throw error;
    }
  },

  async list(filter, page) {
    const where = toWhere(filter);
    const [items, total] = await Promise.all([
      prisma.contactInquiry.findMany({ where, select, orderBy: newestFirst, ...page }),
      prisma.contactInquiry.count({ where }),
    ]);
    return { items: items.map(toInquiryRecord), total };
  },

  async findById(id, now) {
    // 含已刪除：後台單筆詳情支援檢視與復原已刪除聯絡
    const row = await prisma.contactInquiry.findFirst({ where: { id, expiresAt: { gt: now } }, select });
    return row ? toInquiryRecord(row) : null;
  },

  async update(id, now, data, expected) {
    // 版本與更新同一句：同時送出的兩次更新只有一次符合條件
    const updatedAt = new Date(Math.max(now.getTime(), expected.updatedAt.getTime() + 1));
    const { count } = await prisma.contactInquiry.updateMany({
      where: { id, deletedAt: null, expiresAt: { gt: now }, updatedAt: expected.updatedAt, status: expected.status },
      data: { ...data, updatedAt },
    });
    return count > 0 ? updatedAt : null;
  },

  async softDelete(id, now) {
    // 狀態條件與更新同一句，避免刪除與封存同時發生
    const { count } = await prisma.contactInquiry.updateMany({
      where: { id, deletedAt: null, status: { notIn: archivedStatuses }, expiresAt: { gt: now } },
      data: { deletedAt: now },
    });
    return count > 0;
  },

  async restore(id, now) {
    const { count } = await prisma.contactInquiry.updateMany({
      where: { id, deletedAt: { not: null }, expiresAt: { gt: now } },
      data: { deletedAt: null, updatedAt: now },
    });
    return count > 0 ? now : null;
  },

  async latestUnread(now, take) {
    const where = toWhere({ now, status: "UNREAD" });
    const [items, total] = await Promise.all([
      prisma.contactInquiry.findMany({ where, select, orderBy: newestFirst, take }),
      prisma.contactInquiry.count({ where }),
    ]);
    return { items: items.map(toInquiryRecord), total };
  },

  async listBatch(filter, after: InquiryRecord | null, take) {
    const cursor: Prisma.ContactInquiryWhereInput = after
      ? { OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] }
      : {};
    const rows = await prisma.contactInquiry.findMany({ where: { ...toWhere(filter), ...cursor }, select, orderBy: newestFirst, take });
    return rows.map(toInquiryRecord);
  },

  count(filter) {
    return prisma.contactInquiry.count({ where: toWhere(filter) });
  },

  // 通知欄位以原生 SQL 寫入：Prisma 會一併更新 updatedAt，讓後台的版本比對誤判衝突
  // 欄位是不含時區的 UTC 時間：明確換算，結果不受連線的 TimeZone 影響
  async claimNotification(id, now, notAttemptedSince) {
    // 時間參數以不含時區的 UTC 字串送出；轉成 timestamptz 會被當成連線時區的時間
    const count = await prisma.$executeRaw`
      UPDATE "ContactInquiry" SET "notifyAttemptedAt" = ${now}::timestamp
      WHERE "id" = ${id}
        AND (${notAttemptedSince}::timestamp IS NULL OR "notifyAttemptedAt" IS NULL
          OR "notifyAttemptedAt" <= ${notAttemptedSince}::timestamp)`;
    return count > 0;
  },

  async setNotifyStatus(id, status) {
    // 寄送期間資料被清除時不視為錯誤
    await prisma.$executeRaw`
      UPDATE "ContactInquiry" SET "notifyStatus" = ${status}::"InquiryNotifyStatus"
      WHERE "id" = ${id} AND "notifyStatus" IS DISTINCT FROM 'SENT'::"InquiryNotifyStatus"`;
  },

  async purgeExpired(now) {
    const [{ count }] = await prisma.$transaction([
      prisma.contactInquiry.deleteMany({ where: { expiresAt: { lte: now } } }),
      prisma.inquiryRetentionState.upsert({
        where: { id: RETENTION_STATE_ID },
        create: { id: RETENTION_STATE_ID, lastPurgedAt: now },
        update: { lastPurgedAt: now },
      }),
    ]);
    return count;
  },

  async lastPurgedAt() {
    const state = await prisma.inquiryRetentionState.findUnique({ where: { id: RETENTION_STATE_ID } });
    return state?.lastPurgedAt ?? null;
  },
};
