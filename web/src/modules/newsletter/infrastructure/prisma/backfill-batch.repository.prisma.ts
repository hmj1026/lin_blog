import type { NewsletterBackfillBatch, NewsletterDeliveryStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { NewsletterBatchConflict, type NewsletterBackfillBatchRepository, type BackfillBatchResult } from "../../application/backfill-batch";
import { NewsletterConfigurationUnavailable, isRecentNewsletterTest } from "../../application/administration";
import { classifyBackfillSubscriber } from "../../application/backfill-eligibility";
import { BACKFILL_PREVIEW_VERSION } from "../../domain/backfill-policy";
import { UNFINISHED_DELIVERY_STATUSES } from "../../domain/delivery-policy";
import { findLastTestAcceptance } from "./delivery.repository.prisma";
import { lockState, lockSubscriber } from "./delivery-locks";
import { enqueueSubscriberDelivery } from "./delivery-enqueue";
import { toSubscriberRecord } from "./mappers";

/** 設定鎖與原子 SENDING 共用；等待鎖後再取時間核對測試證據。 */
async function requireReadiness(tx: Prisma.TransactionClient, fingerprint: string, clock: () => Date) {
  await tx.$queryRaw`SELECT "key" FROM "SiteSetting" WHERE "key" = 'default' FOR SHARE`;
  const setting = await tx.siteSetting.findUnique({ where: { key: "default" } });
  const acceptedAt = await findLastTestAcceptance(tx, fingerprint);
  if (!setting?.newsletterEmailEnabled || !isRecentNewsletterTest(acceptedAt, clock())) throw new NewsletterConfigurationUnavailable();
}

type BatchStatusGroup = { status: NewsletterDeliveryStatus; _count: number; _max: { lastAttemptAt: Date | null; completedAt: Date | null; requestedAt: Date | null } };

/** 合併 live 工作與已清除工作的歸檔計數；兩者須來自同一 snapshot。 */
function toBatchResult(batch: NewsletterBackfillBatch, groups: readonly BatchStatusGroup[]): BackfillBatchResult {
  const counts: Record<string, number> = { QUEUED: 0, SENDING: 0, ACCEPTED: 0, RETRYABLE: 0, UNKNOWN: 0, FAILED: 0, CANCELLED: 0, EXPIRED: 0 };
  for (const key of Object.keys(counts)) counts[key] = (batch.archivedCounts as Record<string, number>)[key] ?? 0;
  for (const group of groups) counts[group.status] += group._count;
  const progressAt = new Date(Math.max(batch.progressAt.getTime(), ...groups.flatMap(group => Object.values(group._max).map(value => value?.getTime() ?? 0))));
  return { id: batch.id, status: batch.status, included: batch.included, skipped: batch.skipped, counts,
    createdAt: batch.createdAt, updatedAt: batch.updatedAt, progressAt, pauseCode: batch.pauseCode };
}

/** 固定快照轉成同一工作表；全域鎖協調 dispatch 與管理員控制。 */
export const newsletterBackfillBatchRepositoryPrisma: NewsletterBackfillBatchRepository = {
  async start(input) {
    return prisma.$transaction(async tx => {
      await lockState(tx);
      await requireReadiness(tx, input.fingerprint, input.clock);
      const existing = await tx.newsletterBackfillBatch.findUnique({ where: { previewId: input.previewId } });
      if (existing) return existing.id;
      await tx.$queryRaw`SELECT "id" FROM "NewsletterBackfillPreview" WHERE "id" = ${input.previewId} FOR UPDATE`;
      const preview = await tx.newsletterBackfillPreview.findUnique({ where: { id: input.previewId } });
      const now = input.clock();
      if (!preview || preview.version !== BACKFILL_PREVIEW_VERSION || preview.expiresAt <= now) throw new NewsletterBatchConflict();
      const eligible = (preview.counts as Record<string, number>).ELIGIBLE;
      if (!Number.isSafeInteger(eligible) || eligible < 0) throw new NewsletterBatchConflict();
      await tx.newsletterBackfillBatch.create({ data: { id: input.id, previewId: preview.id, actorId: input.actorId, lastActorId: input.actorId, configurationFingerprint: input.fingerprint,
        createdAt: now, updatedAt: now, progressAt: now,
      } });
      let included = 0;
      let cursor = "";
      for (;;) {
        const members = await tx.newsletterBackfillPreviewMember.findMany({ where: { previewId: preview.id, subscriberId: { gt: cursor } }, orderBy: { subscriberId: "asc" }, take: 500 });
        if (!members.length) break;
        for (const member of members) {
          await lockSubscriber(tx, member.subscriberId);
          const row = await tx.subscriber.findUnique({ where: { id: member.subscriberId } });
          if (!row) continue;
          const record = toSubscriberRecord(row);
          const pending = await tx.newsletterDeliveryJob.count({ where: { subscriberId: row.id, requestId: member.requestId, purpose: "confirmation", OR: [{ initialKey: { not: null } }, { status: { in: [...UNFINISHED_DELIVERY_STATUSES] } }] } });
          if (classifyBackfillSubscriber(record, { now: input.clock(), expectedRequestId: member.requestId, hasPendingWork: pending > 0 }) !== "ELIGIBLE") continue;
          await enqueueSubscriberDelivery(tx, { record, result: null, deliveryRequest: { purpose: "confirmation", requestedAt: input.clock(), batchId: input.id } });
          included++;
        }
        cursor = members[members.length - 1].subscriberId;
      }
      await requireReadiness(tx, input.fingerprint, input.clock);
      await tx.newsletterBackfillPreviewMember.deleteMany({ where: { previewId: preview.id } });
      await tx.newsletterBackfillBatch.update({ where: { id: input.id }, data: { included, skipped: eligible - included } });
      return input.id;
    }, { timeout: 20_000 });
  },

  async control(input) {
    await prisma.$transaction(async tx => {
      await lockState(tx);
      if (input.action === "resume") {
        if (!input.fingerprint) throw new NewsletterConfigurationUnavailable();
        await requireReadiness(tx, input.fingerprint, input.clock);
      }
      const batch = await tx.newsletterBackfillBatch.findUnique({ where: { id: input.id } });
      if (!batch || batch.status === "CANCELLED" && input.action !== "cancel") throw new NewsletterBatchConflict();
      const now = input.clock();
      // subscriber → job → batch 的固定順序；狀態改變仍在 HTTP 前重新核對。
      if (input.action === "resume") {
        const jobs = await tx.newsletterDeliveryJob.findMany({ where: { batchId: batch.id, status: { in: ["QUEUED", "RETRYABLE", "UNKNOWN"] } }, orderBy: { subscriberId: "asc" } });
        for (const job of jobs) {
          if (!job.subscriberId) continue;
          await lockSubscriber(tx, job.subscriberId);
          const row = await tx.subscriber.findUnique({ where: { id: job.subscriberId } });
          if (!row || classifyBackfillSubscriber(toSubscriberRecord(row), { now: input.clock(), expectedRequestId: job.requestId ?? undefined, ownedInitialJobId: job.id, hasPendingWork: false }) !== "ELIGIBLE") {
            await tx.newsletterDeliveryJob.updateMany({ where: { id: job.id, status: { not: "SENDING" } }, data: { status: job.uncertain ? "UNKNOWN" : "EXPIRED", nextAttemptAt: null, completedAt: job.uncertain ? null : now, errorCode: "INELIGIBLE" } });
          }
        }
      }
      if (input.action === "cancel") {
        await tx.newsletterDeliveryJob.updateMany({ where: { batchId: batch.id, status: { in: ["QUEUED", "RETRYABLE", "UNKNOWN"] }, uncertain: false }, data: { status: "CANCELLED", completedAt: now, nextAttemptAt: null, errorCode: "BATCH_CANCELLED" } });
        await tx.newsletterDeliveryJob.updateMany({ where: { batchId: batch.id, status: { in: ["RETRYABLE", "UNKNOWN"] }, uncertain: true }, data: { nextAttemptAt: null, errorCode: "BATCH_CANCELLED" } });
      }
      await tx.newsletterBackfillBatch.update({ where: { id: batch.id }, data: { status: input.action === "resume" ? "ACTIVE" : input.action === "pause" ? "PAUSED" : "CANCELLED",
        configurationFingerprint: input.fingerprint ?? batch.configurationFingerprint, updatedAt: now, lastActorId: input.actorId, pauseCode: input.action === "pause" ? "MANUAL" : null,
      } });
    }, { timeout: 20_000 });
  },

  async get(id) {
    // 同一 snapshot 合併 live + archived，避免清理競爭造成重複或漏算。
    return prisma.$transaction(async tx => {
      const batch = await tx.newsletterBackfillBatch.findUnique({ where: { id } });
      if (!batch) return null;
      const groups = await tx.newsletterDeliveryJob.groupBy({ by: ["status"], where: { batchId: id }, _count: true, _max: { lastAttemptAt: true, completedAt: true, requestedAt: true } });
      return toBatchResult(batch, groups);
    }, { isolationLevel: "RepeatableRead" });
  },

  async list() {
    // 整張清單共用一個 snapshot 與連線，不為每個批次各開交易。
    return prisma.$transaction(async tx => {
      const batches = await tx.newsletterBackfillBatch.findMany({ take: 20, orderBy: { createdAt: "desc" } });
      const groups = await tx.newsletterDeliveryJob.groupBy({ by: ["batchId", "status"], where: { batchId: { in: batches.map(batch => batch.id) } }, _count: true, _max: { lastAttemptAt: true, completedAt: true, requestedAt: true } });
      return batches.map(batch => toBatchResult(batch, groups.filter(group => group.batchId === batch.id)));
    }, { isolationLevel: "RepeatableRead" });
  },
};
