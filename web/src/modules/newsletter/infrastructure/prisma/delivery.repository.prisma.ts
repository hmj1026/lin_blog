import { BACKFILL_MINIMUM_REMAINING_MS } from "../../domain/backfill-policy";
import { determineDeliveryOutcome } from "../../domain/delivery-outcome";
import { NewsletterRecoveryConflict, type NewsletterRecoveryRepository } from "../../application/recovery";
import { defaultNewsletterBudgets } from "../../application/delivery-settings";
import type { NewsletterAdministrationRepository } from "../../application/administration";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { NewsletterDeliveryRepository } from "../../application/delivery-ports";
import { DELIVERY_INTERVAL_MS, DELIVERY_TIMEOUT_MS, DELIVERY_RETRY_WINDOW_MS, UNFINISHED_DELIVERY_STATUSES, nextDeliveryRetry, deliveryQuotaPeriods } from "../../domain/delivery-policy";
import { getPendingRequestDeadline, REQUEST_DAY_MS } from "../../domain/request-policy";
import { lockDeliveryJob, lockState, lockSubscription } from "./delivery-locks";
import { toNewsletterSubscriptionRecord } from "./mappers";
import type { NewsletterCredential } from "../../application/ports";

/** 交易完成前已無剩餘寄送時間；拋出後整筆準備／配額回滾。 */
class DeliveryBudgetEnded extends Error {}

/** 同一用途的憑證寫入及未發送回滾共用 mapping。 */
function credentialData(purpose: string, credential: NewsletterCredential | null): Prisma.NewsletterSubscriptionUpdateInput {
  return purpose === "confirmation" ? {
    confirmationTokenHash: credential?.tokenHash ?? null, confirmationNonce: credential?.nonce ?? null, confirmationIssuedAt: credential?.issuedAt ?? null,
    confirmationExpiresAt: credential?.expiresAt ?? null, confirmationDeliveryRequestedAt: credential?.deliveryRequestedAt ?? null,
  } : {
    managementTokenHash: credential?.tokenHash ?? null, managementNonce: credential?.nonce ?? null, managementIssuedAt: credential?.issuedAt ?? null,
    managementExpiresAt: credential?.expiresAt ?? null, managementDeliveryRequestedAt: credential?.deliveryRequestedAt ?? null,
  };
}

/** 配額採無個資 aggregate counter；工作清除不會恢復已接受或不明寄件的名額。 */
async function reserveQuota(tx: Prisma.TransactionClient, now: Date, limits: { newsletterDailyLimit: number; newsletterMonthlyLimit: number; newsletterBackfillDailyLimit: number }, backfill: boolean): Promise<string | null> {
  const period = deliveryQuotaPeriods(now);
  const budgets: Array<readonly [string, number, Date]> = [[period.day, limits.newsletterDailyLimit, period.nextDay], [period.month, limits.newsletterMonthlyLimit, period.nextMonth]];
  if (backfill) budgets.push([`backfill:${period.day}`, limits.newsletterBackfillDailyLimit, period.nextDay]);
  for (const [id, limit, reset] of budgets) {
    const current = await tx.newsletterQuotaPeriod.upsert({ where: { id }, create: { id, expiresAt: new Date(reset.getTime() + 30 * REQUEST_DAY_MS) }, update: {} });
    if (current.used >= limit) return id.startsWith("backfill:") ? "BACKFILL_DAILY_QUOTA" : id.startsWith("day:") ? "DAILY_QUOTA" : "MONTHLY_QUOTA";
  }
  await tx.newsletterQuotaPeriod.updateMany({ where: { id: { in: budgets.map(([id]) => id) } }, data: { used: { increment: 1 } } });
  return null;
}

/** 只有已知未接受的 HTTP 拒絕才能釋放本地名額。 */
async function releaseQuota(tx: Prisma.TransactionClient, reservedAt: Date, backfill: boolean) {
  const period = deliveryQuotaPeriods(reservedAt);
  await tx.newsletterQuotaPeriod.updateMany({ where: { id: { in: [period.day, period.month, ...(backfill ? [`backfill:${period.day}`] : [])] }, used: { gt: 0 } }, data: { used: { decrement: 1 } } });
}

/** 呼叫端持有 NewsletterSubscription 鎖時，僅第一次可能接受會收緊同一申請輪次的期限。 */
async function recordFirstPossibleAcceptance(tx: Prisma.TransactionClient, input: {
  subscriptionId: string | null;
  requestId: string | null;
  firstPossibleAcceptanceAt: Date | null;
}): Promise<void> {
  if (!input.subscriptionId || !input.requestId || !input.firstPossibleAcceptanceAt) return;
  const subscription = await tx.newsletterSubscription.findUnique({ where: { id: input.subscriptionId } });
  if (!subscription || subscription.status !== "PENDING" || subscription.requestId !== input.requestId
    || !subscription.requestExpiresAt || subscription.requestFirstAcceptedAt) return;
  await tx.newsletterSubscription.update({ where: { id: subscription.id }, data: {
    requestFirstAcceptedAt: input.firstPossibleAcceptanceAt,
    requestExpiresAt: getPendingRequestDeadline({ requestedAt: subscription.requestedAt, request: {
      expiresAt: subscription.requestExpiresAt,
      firstAcceptedAt: input.firstPossibleAcceptanceAt,
    } }),
  } });
}

/** 同一配置最近一次被 provider 接受的管理者測試；readiness 顯示與批次開始共用此證據。 */
export async function findLastTestAcceptance(db: Prisma.TransactionClient, fingerprint: string): Promise<Date | null> {
  const accepted = await db.newsletterDeliveryJob.findFirst({ where: { purpose: "test", configurationFingerprint: fingerprint, status: "ACCEPTED" }, orderBy: { acceptedAt: "desc" }, select: { acceptedAt: true } });
  return accepted?.acceptedAt ?? null;
}

/** 所有外部 HTTP 都由 application 在此 repository 交易完成後執行。 */
export const newsletterDeliveryRepositoryPrisma: NewsletterDeliveryRepository & NewsletterAdministrationRepository & NewsletterRecoveryRepository = {
  async acquireWorker(input) {
    return prisma.$transaction(async (tx) => {
      const state = await lockState(tx);
      if (state.leaseOwner && state.leaseExpiresAt && state.leaseExpiresAt > input.now) return false;
      const abandoned = await tx.newsletterDeliveryJob.findMany({ where: { status: "SENDING", leaseExpiresAt: { lte: input.now } } });
      for (const job of abandoned) {
        if (job.subscriptionId) await lockSubscription(tx, job.subscriptionId);
        await lockDeliveryJob(tx, job.id);
        await recordFirstPossibleAcceptance(tx, {
          subscriptionId: job.subscriptionId,
          requestId: job.requestId,
          firstPossibleAcceptanceAt: job.purpose === "confirmation" ? job.firstAttemptAt : null,
        });
        await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: {
          status: "UNKNOWN", uncertain: true, errorCode: "LEASE_EXPIRED", leaseOwner: null, leaseExpiresAt: null,
          nextAttemptAt: nextDeliveryRetry({ ...job, now: input.now }),
        } });
      }
      await tx.newsletterWorkerState.update({ where: { id: "default" }, data: {
        leaseOwner: input.owner, leaseExpiresAt: input.leaseUntil, lastStartedAt: input.now,
      } });
      return true;
    });
  },

  async startNext(input) {
    try { return await prisma.$transaction(async (tx) => {
      const state = await lockState(tx);
      let now = input.clock();
      if (state.leaseOwner !== input.owner || !state.leaseExpiresAt || state.leaseExpiresAt <= now) return { kind: "idle", reason: "LEASE_LOST" };
      // 關閉開關的 mutation 與 SENDING 轉換以同一設定 row 協調先後。
      await tx.$queryRaw`SELECT "key" FROM "SiteSetting" WHERE "key" = 'default' FOR SHARE`;
      const setting = await tx.siteSetting.findUnique({ where: { key: "default" }, select: { newsletterEmailEnabled: true, newsletterDailyLimit: true, newsletterMonthlyLimit: true, newsletterBackfillDailyLimit: true } });
      if (!setting?.newsletterEmailEnabled) return { kind: "idle", reason: "EMAIL_DISABLED" };
      const paused = state.pauseCode && state.pausedFingerprint === input.fingerprint && (!state.pausedUntil || state.pausedUntil > now);
      // 認證暫停沒有期限；只放行管理者測試作為探測，讀者工作不消耗 attempt。
      const probing = paused && state.pauseCode === "AUTHENTICATION";
      if (paused && !probing) return { kind: "idle", reason: state.pauseCode };
      if (state.nextCallAt && state.nextCallAt > now) return { kind: "wait", milliseconds: state.nextCallAt.getTime() - now.getTime() };

      const candidate = await tx.newsletterDeliveryJob.findFirst({
        where: { status: { in: ["QUEUED", "RETRYABLE", "UNKNOWN"] }, nextAttemptAt: { lte: now }, ...(probing ? { purpose: "test" } : {}), OR: [{ batchId: null }, { batch: { status: "ACTIVE" } }] },
        orderBy: [{ batchId: { sort: "asc", nulls: "first" } }, { requestedAt: "asc" }, { id: "asc" }],
      });
      if (!candidate) return { kind: "idle", reason: probing ? state.pauseCode : null };
      if (candidate.batchId) {
        const batch = await tx.newsletterBackfillBatch.findUniqueOrThrow({ where: { id: candidate.batchId } });
        if (batch.configurationFingerprint !== input.fingerprint) {
          await tx.newsletterBackfillBatch.update({ where: { id: batch.id }, data: { status: "PAUSED", pauseCode: "CONFIGURATION_CHANGED", updatedAt: now } });
          return { kind: "skipped" }; // 取得 batch 鎖後立即結束，不再反向等待 NewsletterSubscription/job。
        }
      }
      if (candidate.subscriptionId) {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Subscriber" WHERE "id" = ${candidate.subscriptionId} FOR UPDATE SKIP LOCKED`;
        if (!locked.length) return { kind: "skipped" };
      }
      const subscription = candidate.subscriptionId ? await tx.newsletterSubscription.findUniqueOrThrow({ where: { id: candidate.subscriptionId } }) : null;
      await lockDeliveryJob(tx, candidate.id);
      const job = await tx.newsletterDeliveryJob.findUnique({ where: { id: candidate.id } });
      if (!job || !["QUEUED", "RETRYABLE", "UNKNOWN"].includes(job.status)) return { kind: "skipped" };
      now = input.clock();
      if (now.getTime() > input.deadline.getTime() - DELIVERY_TIMEOUT_MS || state.leaseExpiresAt <= now) return { kind: "idle", reason: "RUN_BUDGET" };
      const record = subscription ? toNewsletterSubscriptionRecord(subscription) : null;
      const prepared = input.prepare(job, record, now);
      if (prepared.kind === "cancel") {
        await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: {
          status: job.uncertain ? "UNKNOWN" : prepared.code === "REQUEST_EXPIRED" || prepared.code === "TOKEN_EXPIRED" ? "EXPIRED" : "CANCELLED",
          completedAt: job.uncertain ? null : now, nextAttemptAt: null, errorCode: prepared.code,
        } });
        return { kind: "skipped" };
      }
      if (prepared.kind === "defer") {
        await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: { nextAttemptAt: prepared.until } });
        return { kind: "skipped" };
      }
      if (job.payloadFingerprint && (job.payloadFingerprint !== prepared.payloadFingerprint || job.configurationFingerprint !== input.fingerprint)) {
        await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: { status: "UNKNOWN", nextAttemptAt: null, errorCode: "PAYLOAD_CHANGED" } });
        return { kind: "skipped" };
      }
      if (!job.quotaReservedAt) {
        const quotaError = await reserveQuota(tx, now, setting, Boolean(job.batchId));
        if (quotaError) return { kind: "idle", reason: quotaError };
      }
      const credential = prepared.credential;
      if (subscription && credential) await tx.newsletterSubscription.update({ where: { id: subscription.id }, data: credentialData(job.purpose, credential) });
      await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: {
        status: "SENDING", attempts: { increment: 1 }, firstAttemptAt: job.firstAttemptAt ?? now, lastAttemptAt: now,
        leaseOwner: input.owner, leaseExpiresAt: state.leaseExpiresAt,
        configurationFingerprint: input.fingerprint, payloadFingerprint: prepared.payloadFingerprint, siteName: prepared.siteName,
        credentialNonce: credential?.nonce, credentialIssuedAt: credential?.issuedAt, credentialExpiresAt: credential?.expiresAt, credentialTokenHash: credential?.tokenHash,
        quotaReservedAt: job.quotaReservedAt ?? now, errorCode: null,
      } });
      await tx.newsletterWorkerState.update({ where: { id: "default" }, data: {
        nextCallAt: new Date(now.getTime() + DELIVERY_INTERVAL_MS),
        ...(probing ? {} : { pauseCode: null, pausedUntil: null, pausedFingerprint: null }),
      } });
      if (input.clock().getTime() > input.deadline.getTime() - DELIVERY_TIMEOUT_MS) throw new DeliveryBudgetEnded();
      return { kind: "ready", jobId: job.id, idempotencyKey: job.idempotencyKey, message: prepared.message,
        validUntil: new Date(Math.min(job.batchId && record ? getPendingRequestDeadline(record).getTime() - BACKFILL_MINIMUM_REMAINING_MS + 1 : Infinity, state.leaseExpiresAt.getTime(), job.firstAttemptAt ? job.firstAttemptAt.getTime() + DELIVERY_RETRY_WINDOW_MS : Infinity, credential?.expiresAt.getTime() ?? Infinity, job.purpose === "confirmation" && record ? getPendingRequestDeadline(record).getTime() : Infinity)),
        reservedAt: now, previousJob: job, previousCredential: job.purpose === "confirmation" ? record?.confirmationCredential ?? null : record?.managementCredential ?? null,
      };
    }); } catch (error) {
      if (error instanceof DeliveryBudgetEnded) return { kind: "idle", reason: "RUN_BUDGET" };
      throw error;
    }
  },

  async abortUnsent(input) {
    await prisma.$transaction(async (tx) => {
      await lockState(tx);
      const candidate = await tx.newsletterDeliveryJob.findUnique({ where: { id: input.jobId } });
      if (!candidate) return;
      if (candidate.subscriptionId) await lockSubscription(tx, candidate.subscriptionId);
      const job = await tx.newsletterDeliveryJob.findUnique({ where: { id: input.jobId } });
      if (!job || job.status !== "SENDING" || job.leaseOwner !== input.owner || job.attempts !== input.previousJob.attempts + 1) return;
      if (job.quotaReservedAt && !input.previousJob.quotaReservedAt) await releaseQuota(tx, job.quotaReservedAt, Boolean(job.batchId));
      const subscription = job.subscriptionId ? await tx.newsletterSubscription.findUnique({ where: { id: job.subscriptionId } }) : null;
      const sameRound = subscription?.requestId === job.requestId && (job.purpose === "confirmation"
        ? subscription?.status === "PENDING"
        : subscription?.status === "CONFIRMED" && subscription.confirmedAt?.getTime() === job.confirmedAt?.getTime());
      const currentHash = job.purpose === "confirmation" ? subscription?.confirmationTokenHash : subscription?.managementTokenHash;
      const canRestore = job.purpose === "test" || sameRound && currentHash === job.credentialTokenHash;
      if (canRestore && job.subscriptionId) await tx.newsletterSubscription.update({ where: { id: job.subscriptionId }, data: credentialData(job.purpose, input.previousCredential) });
      await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: {
        status: canRestore ? input.previousJob.status : job.uncertain ? "UNKNOWN" : "CANCELLED",
        completedAt: canRestore || job.uncertain ? null : input.now, errorCode: canRestore ? input.previousJob.errorCode : "REQUEST_CHANGED",
        attempts: input.previousJob.attempts, firstAttemptAt: input.previousJob.firstAttemptAt, lastAttemptAt: input.previousJob.lastAttemptAt,
        nextAttemptAt: canRestore ? input.previousJob.nextAttemptAt : null, leaseOwner: null, leaseExpiresAt: null,
        quotaReservedAt: input.previousJob.quotaReservedAt, configurationFingerprint: input.previousJob.configurationFingerprint, payloadFingerprint: input.previousJob.payloadFingerprint, siteName: input.previousJob.siteName,
        credentialNonce: input.previousJob.credentialNonce, credentialIssuedAt: input.previousJob.credentialIssuedAt, credentialExpiresAt: input.previousJob.credentialExpiresAt, credentialTokenHash: input.previousJob.credentialTokenHash,
      } });
    });
  },

  async finishAttempt(input) {
    await prisma.$transaction(async (tx) => {
      const state = await lockState(tx);
      // 從 HTTP 完成再間隔一秒，保守涵蓋 startNext 交易耗時，避免實際起始間距縮短。
      await tx.newsletterWorkerState.update({ where: { id: "default" }, data: {
        nextCallAt: new Date(Math.max(state.nextCallAt?.getTime() ?? 0, input.now.getTime() + DELIVERY_INTERVAL_MS)),
      } });
      const candidate = await tx.newsletterDeliveryJob.findUnique({ where: { id: input.jobId } });
      if (!candidate) return; // 已在傳輸中被 retention 一併清除；aggregate 預留仍保留。
      if (candidate.subscriptionId) await lockSubscription(tx, candidate.subscriptionId);
      await lockDeliveryJob(tx, input.jobId);
      const job = await tx.newsletterDeliveryJob.findUnique({ where: { id: input.jobId } });
      if (!job || job.leaseOwner !== input.owner || job.status !== "SENDING") return;
      const { shouldReleaseQuota, firstPossibleAcceptanceAt, pause, ...outcome } = determineDeliveryOutcome(job, input.result, input.now);
      if (shouldReleaseQuota && job.quotaReservedAt) await releaseQuota(tx, job.quotaReservedAt, Boolean(job.batchId));
      await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: { ...outcome, leaseOwner: null, leaseExpiresAt: null } });
      await recordFirstPossibleAcceptance(tx, {
        subscriptionId: job.subscriptionId,
        requestId: job.requestId,
        firstPossibleAcceptanceAt: job.purpose === "confirmation" ? firstPossibleAcceptanceAt : null,
      });
      const probing = state.pauseCode === "AUTHENTICATION" && state.pausedFingerprint === input.fingerprint;
      if (probing && input.result.status === "sent") {
        await tx.newsletterWorkerState.update({ where: { id: "default" }, data: { pauseCode: null, pausedUntil: null, pausedFingerprint: null } });
      } else if (pause && !probing) { // 探測未成功時維持認證暫停，不被較短的限流暫停取代。
        await tx.newsletterWorkerState.update({ where: { id: "default" }, data: {
          pauseCode: pause.code, pausedFingerprint: input.fingerprint,
          pausedUntil: pause.until,
        } });
      }
    });
  },

  async releaseWorker(input) {
    await prisma.newsletterWorkerState.updateMany({ where: { id: "default", leaseOwner: input.owner }, data: {
      leaseOwner: null, leaseExpiresAt: null, lastFinishedAt: input.now, lastAttempts: input.result.attempts,
      lastAccepted: input.result.accepted, lastErrorCode: input.errorCode ?? input.result.blocked,
    } });
  },

  async purgeDeliveryMetadata(input) {
    const cutoff = new Date(input.now.getTime() - 30 * REQUEST_DAY_MS);
    const take = Math.max(1, Math.min(500, Math.trunc(input.take) || 500));
    return prisma.$transaction(async (tx) => {
      await lockState(tx);
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        WITH candidates AS (
          SELECT "id" FROM "NewsletterDeliveryJob" WHERE "completedAt" <= ${cutoff}
          ORDER BY "completedAt", "id" LIMIT ${take} FOR UPDATE SKIP LOCKED
        ) DELETE FROM "NewsletterDeliveryJob" AS job USING candidates WHERE job."id" = candidates."id" RETURNING job."id"
      `;
      await tx.newsletterQuotaPeriod.deleteMany({ where: { expiresAt: { lte: input.now } } });
      return rows.length;
    });
  },

  async listRecoveryCandidates(take) {
    const jobs = await prisma.newsletterDeliveryJob.findMany({ where: { status: { in: ["UNKNOWN", "RETRYABLE", "FAILED"] } },
      take: Math.max(1, Math.min(50, take)), orderBy: [{ requestedAt: "asc" }, { id: "asc" }], include: { subscription: true },
    });
    return jobs.map(({ subscription, ...job }) => ({ job, subscription: subscription ? toNewsletterSubscriptionRecord(subscription) : null }));
  },

  async operateDelivery(input) {
    return prisma.$transaction(async (tx) => {
      await lockState(tx);
      const candidate = await tx.newsletterDeliveryJob.findUnique({ where: { id: input.id } });
      if (!candidate) throw new NewsletterRecoveryConflict();
      if (candidate.subscriptionId) await lockSubscription(tx, candidate.subscriptionId);
      await lockDeliveryJob(tx, input.id);
      const job = await tx.newsletterDeliveryJob.findUnique({ where: { id: input.id } });
      if (!job) throw new NewsletterRecoveryConflict();
      if (input.action === "close" && job.status === "CANCELLED" && job.errorCode === "MANUALLY_CLOSED") return { id: job.id, status: job.status };
      if (!["UNKNOWN", "RETRYABLE", "FAILED"].includes(job.status)) throw new NewsletterRecoveryConflict();
      if (input.action === "close") {
        await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: { status: "CANCELLED", completedAt: input.now, nextAttemptAt: null, errorCode: "MANUALLY_CLOSED" } });
        return { id: job.id, status: "CANCELLED" };
      }
      const subscription = job.subscriptionId ? await tx.newsletterSubscription.findUnique({ where: { id: job.subscriptionId } }) : null;
      if (input.prepare(job, subscription ? toNewsletterSubscriptionRecord(subscription) : null).kind !== "ready") throw new NewsletterRecoveryConflict();
      // 人工排程也不提前既有退避；HTTP 前仍須通過全域 provider pause。
      await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: { nextAttemptAt: new Date(Math.max(input.now.getTime(), job.nextAttemptAt?.getTime() ?? 0)) } });
      return { id: job.id, status: job.status };
    });
  },

  async getBudgetUsage(now) {
    const periods = deliveryQuotaPeriods(now);
    const [setting, counters] = await Promise.all([
      prisma.siteSetting.findUnique({ where: { key: "default" }, select: { newsletterDailyLimit: true, newsletterMonthlyLimit: true, newsletterBackfillDailyLimit: true } }),
      prisma.newsletterQuotaPeriod.findMany({ where: { id: { in: [periods.day, periods.month] } }, select: { id: true, used: true } }),
    ]);
    const limits = setting ?? defaultNewsletterBudgets;
    return { dailyUsed: counters.find((row) => row.id === periods.day)?.used ?? 0, monthlyUsed: counters.find((row) => row.id === periods.month)?.used ?? 0,
      dailyLimit: limits.newsletterDailyLimit, monthlyLimit: limits.newsletterMonthlyLimit, backfillDailyLimit: limits.newsletterBackfillDailyLimit,
      nextDay: periods.nextDay, nextMonth: periods.nextMonth,
    };
  },

  async enqueueTest(input) {
    return prisma.$transaction(async (tx) => {
      await lockState(tx);
      const existing = await tx.newsletterDeliveryJob.findFirst({ where: { purpose: "test", configurationFingerprint: input.fingerprint, status: { in: [...UNFINISHED_DELIVERY_STATUSES] } }, orderBy: { requestedAt: "desc" } });
      const job = existing ?? await tx.newsletterDeliveryJob.create({ data: {
        id: input.id, purpose: "test", requestedAt: input.now, nextAttemptAt: input.now,
        idempotencyKey: `newsletter/${input.id}`, configurationFingerprint: input.fingerprint,
      } });
      return { id: job.id, status: job.status, requestedAt: job.requestedAt, acceptedAt: job.acceptedAt, errorCode: job.errorCode };
    });
  },

  async getTestEvidence(fingerprint) {
    const [latest, acceptedAt] = await Promise.all([
      prisma.newsletterDeliveryJob.findFirst({ where: { purpose: "test" }, orderBy: [{ requestedAt: "desc" }, { id: "desc" }], select: { id: true, status: true, requestedAt: true, acceptedAt: true, errorCode: true } }),
      fingerprint ? findLastTestAcceptance(prisma, fingerprint) : null,
    ]);
    return { latest, acceptedAt };
  },

  async getStatus() {
    const [groups, worker] = await Promise.all([
      prisma.newsletterDeliveryJob.groupBy({ by: ["status"], _count: true }),
      prisma.newsletterWorkerState.findUnique({ where: { id: "default" }, select: {
        lastStartedAt: true, lastFinishedAt: true, lastAttempts: true, lastAccepted: true, lastErrorCode: true, pauseCode: true, pausedUntil: true,
      } }),
    ]);
    return { counts: Object.fromEntries(groups.map((group) => [group.status, group._count])), worker };
  },
};
