import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { BACKFILL_FILTERS, BACKFILL_CATEGORIES, emptyBackfillCounts, type BackfillCandidate } from "../../domain/backfill-policy";
import type { BackfillPreviewSnapshot, NewsletterBackfillPreviewRepository } from "../../application/backfill-preview";

/** 資料庫 JSON 統計須是完整的非負整數，錯誤不靜默當成零。 */
function toSnapshot(row: { id: string; version: string; cutoff: Date; expiresAt: Date; counts: Prisma.JsonValue }): BackfillPreviewSnapshot {
  if (!row.counts || typeof row.counts !== "object" || Array.isArray(row.counts)) throw new Error("Invalid backfill preview counts");
  const counts = emptyBackfillCounts();
  for (const key of BACKFILL_CATEGORIES) {
    const value = row.counts[key];
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("Invalid backfill preview count");
    counts[key] = value;
  }
  return { id: row.id, version: row.version, cutoff: row.cutoff, expiresAt: row.expiresAt, counts, filters: BACKFILL_FILTERS };
}

/** 固定候選輪次的只讀快照；候選被依法刪除時透過 FK 一併移除引用。 */
export const newsletterBackfillRepositoryPrisma: NewsletterBackfillPreviewRepository = {
  async createPreview(input) {
    return prisma.$transaction(async (tx) => {
      const counts = emptyBackfillCounts();
      await tx.newsletterBackfillPreview.create({ data: { id: input.id, version: input.version, cutoff: input.cutoff, expiresAt: input.expiresAt, counts, filters: BACKFILL_FILTERS } });
      let cursor = "";
      for (;;) {
        // 待辦狀態清單須與 domain 的 UNFINISHED_DELIVERY_STATUSES 一致。
        // KEY SHARE 只防止候選在建立引用前被刪除；狀態轉移可照常進行，開始時再核對。
        const candidates = await tx.$queryRaw<BackfillCandidate[]>`
          SELECT subscriber."id" AS "subscriptionId", subscriber."requestId", subscriber."status", subscriber."requestedAt",
            subscriber."requestRetentionDays" AS "retentionDays", subscriber."requestSource" AS "source", subscriber."requestNoticeVersion" AS "noticeVersion", subscriber."requestExpiresAt" AS "expiresAt",
            subscriber."requestFirstAcceptedAt" AS "firstAcceptedAt", subscriber."requestInitialDeliveryId" AS "initialDeliveryId",
            EXISTS (SELECT 1 FROM "NewsletterDeliveryJob" job WHERE job."subscriberId" = subscriber."id"
              AND job."requestId" IS NOT DISTINCT FROM subscriber."requestId" AND job."purpose" = 'confirmation'
              AND (job."initialKey" IS NOT NULL OR job."status" IN ('QUEUED', 'SENDING', 'RETRYABLE', 'UNKNOWN'))) AS "hasPendingWork"
          FROM "Subscriber" subscriber
          WHERE subscriber."requestedAt" <= ${input.cutoff} AND subscriber."id" > ${cursor}
          ORDER BY subscriber."id" LIMIT 500 FOR KEY SHARE OF subscriber
        `;
        if (!candidates.length) break;
        const members: Array<{ previewId: string; subscriptionId: string; requestId: string }> = [];
        for (const candidate of candidates) {
          const category = input.classify(candidate);
          counts[category]++;
          if (category === "ELIGIBLE" && candidate.requestId) members.push({ previewId: input.id, subscriptionId: candidate.subscriptionId, requestId: candidate.requestId });
        }
        if (members.length) await tx.newsletterBackfillPreviewMember.createMany({ data: members });
        cursor = candidates[candidates.length - 1].subscriptionId;
      }
      return toSnapshot(await tx.newsletterBackfillPreview.update({ where: { id: input.id }, data: { counts } }));
    }, { isolationLevel: "RepeatableRead", timeout: 20_000 });
  },

  async getPreview(id) {
    const row = await prisma.newsletterBackfillPreview.findUnique({ where: { id } });
    return row ? toSnapshot(row) : null;
  },

  async purgePreviews(now) {
    return prisma.$executeRaw`
      DELETE FROM "NewsletterBackfillPreview" WHERE "id" IN (
        SELECT "id" FROM "NewsletterBackfillPreview" preview WHERE "expiresAt" <= ${now}
          AND NOT EXISTS (SELECT 1 FROM "NewsletterBackfillBatch" batch WHERE batch."previewId" = preview."id")
        ORDER BY "expiresAt", "id" LIMIT 500 FOR UPDATE SKIP LOCKED
      )
    `;
  },
};
