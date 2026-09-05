import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { NewsletterDeliveryRepository } from "../../application/delivery-ports";
import { DEFAULT_NEWSLETTER_DAILY_LIMIT, DEFAULT_NEWSLETTER_MONTHLY_LIMIT, DELIVERY_INTERVAL_MS, DELIVERY_TIMEOUT_MS, deliveryQuotaPeriods } from "../../domain/delivery-policy";
import { getPendingRequestDeadline, REQUEST_DAY_MS } from "../../domain/request-policy";
import { toSubscriberRecord } from "./mappers";
import type { NewsletterCredential } from "../../application/ports";

/** 交易完成前已無剩餘寄送時間；拋出後整筆準備／配額回滾。 */
class DeliveryBudgetEnded extends Error {}

/** 同一用途的憑證寫入及未發送回滾共用 mapping。 */
function credentialData(purpose: string, credential: NewsletterCredential | null): Prisma.SubscriberUpdateInput {
  return purpose === "confirmation" ? {
    confirmationTokenHash: credential?.tokenHash ?? null, confirmationNonce: credential?.nonce ?? null, confirmationIssuedAt: credential?.issuedAt ?? null,
    confirmationExpiresAt: credential?.expiresAt ?? null, confirmationDeliveryRequestedAt: credential?.deliveryRequestedAt ?? null,
  } : {
    managementTokenHash: credential?.tokenHash ?? null, managementNonce: credential?.nonce ?? null, managementIssuedAt: credential?.issuedAt ?? null,
    managementExpiresAt: credential?.expiresAt ?? null, managementDeliveryRequestedAt: credential?.deliveryRequestedAt ?? null,
  };
}

/** 全域 worker row 同時序列化配額／HTTP 起始時間；所有交易採 state → subscriber → job 的鎖順序。 */
async function lockState(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`INSERT INTO "NewsletterWorkerState" ("id") VALUES ('default') ON CONFLICT ("id") DO NOTHING`;
  await tx.$queryRaw`SELECT "id" FROM "NewsletterWorkerState" WHERE "id" = 'default' FOR UPDATE`;
  return tx.newsletterWorkerState.findUniqueOrThrow({ where: { id: "default" } });
}

/** 配額採無個資 aggregate counter；工作清除不會恢復已接受或不明寄件的名額。 */
async function reserveQuota(tx: Prisma.TransactionClient, now: Date): Promise<string | null> {
  const period = deliveryQuotaPeriods(now);
  for (const [id, limit, reset] of [[period.day, DEFAULT_NEWSLETTER_DAILY_LIMIT, period.nextDay], [period.month, DEFAULT_NEWSLETTER_MONTHLY_LIMIT, period.nextMonth]] as const) {
    const current = await tx.newsletterQuotaPeriod.upsert({ where: { id }, create: { id, expiresAt: new Date(reset.getTime() + 30 * REQUEST_DAY_MS) }, update: {} });
    if (current.used >= limit) return id.startsWith("day:") ? "DAILY_QUOTA" : "MONTHLY_QUOTA";
  }
  await tx.newsletterQuotaPeriod.updateMany({ where: { id: { in: [period.day, period.month] } }, data: { used: { increment: 1 } } });
  return null;
}

/** 只有已知未接受的 HTTP 拒絕才能釋放本地名額。 */
async function releaseQuota(tx: Prisma.TransactionClient, reservedAt: Date) {
  const period = deliveryQuotaPeriods(reservedAt);
  await tx.newsletterQuotaPeriod.updateMany({ where: { id: { in: [period.day, period.month] }, used: { gt: 0 } }, data: { used: { decrement: 1 } } });
}

/** 所有外部 HTTP 都由 application 在此 repository 交易完成後執行。 */
export const newsletterDeliveryRepositoryPrisma: NewsletterDeliveryRepository = {
  async acquireWorker(input) {
    return prisma.$transaction(async (tx) => {
      const state = await lockState(tx);
      if (state.leaseOwner && state.leaseExpiresAt && state.leaseExpiresAt > input.now) return false;
      await tx.newsletterDeliveryJob.updateMany({
        where: { status: "SENDING", leaseExpiresAt: { lte: input.now } },
        data: { status: "UNKNOWN", errorCode: "LEASE_EXPIRED", leaseOwner: null, leaseExpiresAt: null },
      });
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
      const setting = await tx.siteSetting.findUnique({ where: { key: "default" }, select: { newsletterEmailEnabled: true } });
      if (!setting?.newsletterEmailEnabled) return { kind: "idle", reason: "EMAIL_DISABLED" };
      if (state.pauseCode && state.pausedFingerprint === input.fingerprint && (!state.pausedUntil || state.pausedUntil > now)) return { kind: "idle", reason: state.pauseCode };
      if (state.nextCallAt && state.nextCallAt > now) return { kind: "wait", milliseconds: state.nextCallAt.getTime() - now.getTime() };

      const candidate = await tx.newsletterDeliveryJob.findFirst({
        where: { status: "QUEUED", nextAttemptAt: { lte: now } }, orderBy: [{ requestedAt: "asc" }, { id: "asc" }],
      });
      if (!candidate) return { kind: "idle", reason: null };
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Subscriber" WHERE "id" = ${candidate.subscriberId} FOR UPDATE SKIP LOCKED`;
      if (!locked.length) return { kind: "skipped" };
      const subscriber = await tx.subscriber.findUniqueOrThrow({ where: { id: candidate.subscriberId } });
      await tx.$queryRaw`SELECT "id" FROM "NewsletterDeliveryJob" WHERE "id" = ${candidate.id} FOR UPDATE`;
      const job = await tx.newsletterDeliveryJob.findUnique({ where: { id: candidate.id } });
      if (!job || job.status !== "QUEUED") return { kind: "skipped" };
      now = input.clock();
      if (now.getTime() > input.deadline.getTime() - DELIVERY_TIMEOUT_MS || state.leaseExpiresAt <= now) return { kind: "idle", reason: "RUN_BUDGET" };
      const record = toSubscriberRecord(subscriber);
      const prepared = input.prepare(job, record, now);
      if (prepared.kind === "cancel") {
        await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: {
          status: prepared.code === "REQUEST_EXPIRED" ? "EXPIRED" : "CANCELLED", completedAt: now, errorCode: prepared.code,
        } });
        return { kind: "skipped" };
      }
      if (prepared.kind === "defer") {
        await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: { nextAttemptAt: prepared.until } });
        return { kind: "skipped" };
      }
      if (job.payloadFingerprint && (job.payloadFingerprint !== prepared.payloadFingerprint || job.configurationFingerprint !== input.fingerprint)) {
        await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: { status: "UNKNOWN", errorCode: "PAYLOAD_CHANGED" } });
        return { kind: "skipped" };
      }
      if (!job.quotaReservedAt) {
        const quotaError = await reserveQuota(tx, now);
        if (quotaError) return { kind: "idle", reason: quotaError };
      }
      const credential = prepared.credential;
      await tx.subscriber.update({ where: { id: subscriber.id }, data: credentialData(job.purpose, credential) });
      await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: {
        status: "SENDING", attempts: { increment: 1 }, firstAttemptAt: job.firstAttemptAt ?? now, lastAttemptAt: now,
        leaseOwner: input.owner, leaseExpiresAt: state.leaseExpiresAt,
        configurationFingerprint: input.fingerprint, payloadFingerprint: prepared.payloadFingerprint,
        credentialNonce: credential.nonce, credentialIssuedAt: credential.issuedAt, credentialExpiresAt: credential.expiresAt, credentialTokenHash: credential.tokenHash,
        quotaReservedAt: job.quotaReservedAt ?? now, errorCode: null,
      } });
      await tx.newsletterWorkerState.update({ where: { id: "default" }, data: {
        nextCallAt: new Date(now.getTime() + DELIVERY_INTERVAL_MS), pauseCode: null, pausedUntil: null, pausedFingerprint: null,
      } });
      if (input.clock().getTime() > input.deadline.getTime() - DELIVERY_TIMEOUT_MS) throw new DeliveryBudgetEnded();
      return { kind: "ready", jobId: job.id, idempotencyKey: job.idempotencyKey, message: prepared.message,
        validUntil: new Date(Math.min(state.leaseExpiresAt.getTime(), credential.expiresAt.getTime(), job.purpose === "confirmation" ? getPendingRequestDeadline(record).getTime() : Infinity)),
        reservedAt: now, previousCredential: job.purpose === "confirmation" ? record.confirmationCredential : record.managementCredential,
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
      await tx.$queryRaw`SELECT "id" FROM "Subscriber" WHERE "id" = ${candidate.subscriberId} FOR UPDATE`;
      const job = await tx.newsletterDeliveryJob.findUnique({ where: { id: input.jobId } });
      if (!job || job.status !== "SENDING" || job.leaseOwner !== input.owner || job.attempts !== 1) return;
      if (job.quotaReservedAt) await releaseQuota(tx, job.quotaReservedAt);
      const subscriber = await tx.subscriber.findUnique({ where: { id: job.subscriberId } });
      const sameRound = subscriber?.requestId === job.requestId && (job.purpose === "confirmation"
        ? subscriber?.status === "PENDING"
        : subscriber?.status === "CONFIRMED" && subscriber.confirmedAt?.getTime() === job.confirmedAt?.getTime());
      const currentHash = job.purpose === "confirmation" ? subscriber?.confirmationTokenHash : subscriber?.managementTokenHash;
      const canRestore = sameRound && currentHash === job.credentialTokenHash;
      if (canRestore) await tx.subscriber.update({ where: { id: job.subscriberId }, data: credentialData(job.purpose, input.previousCredential) });
      await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: {
        status: canRestore ? "QUEUED" : "CANCELLED", completedAt: canRestore ? null : input.now, errorCode: canRestore ? null : "REQUEST_CHANGED",
        attempts: 0, firstAttemptAt: null, lastAttemptAt: null, leaseOwner: null, leaseExpiresAt: null,
        quotaReservedAt: null, configurationFingerprint: null, payloadFingerprint: null,
        credentialNonce: null, credentialIssuedAt: null, credentialExpiresAt: null, credentialTokenHash: null,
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
      await tx.$queryRaw`SELECT "id" FROM "Subscriber" WHERE "id" = ${candidate.subscriberId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "NewsletterDeliveryJob" WHERE "id" = ${input.jobId} FOR UPDATE`;
      const job = await tx.newsletterDeliveryJob.findUnique({ where: { id: input.jobId } });
      if (!job || job.leaseOwner !== input.owner || job.status !== "SENDING") return;
      const sent = input.result.status === "sent";
      const failed = input.result.status === "failed";
      if (failed && job.quotaReservedAt) await releaseQuota(tx, job.quotaReservedAt);
      await tx.newsletterDeliveryJob.update({ where: { id: job.id }, data: {
        status: sent ? "ACCEPTED" : failed ? "FAILED" : "UNKNOWN",
        acceptedAt: sent ? input.now : null, completedAt: sent || failed ? input.now : null,
        errorCode: input.result.status === "sent" ? null : input.result.code,
        leaseOwner: null, leaseExpiresAt: null, quotaReservedAt: failed ? null : job.quotaReservedAt,
      } });
      if (sent && job.purpose === "confirmation") {
        const subscriber = await tx.subscriber.findUnique({ where: { id: job.subscriberId } });
        if (subscriber?.requestId === job.requestId && subscriber.requestExpiresAt && !subscriber.requestFirstAcceptedAt) {
          await tx.subscriber.update({ where: { id: subscriber.id }, data: {
            requestFirstAcceptedAt: input.now,
            requestExpiresAt: getPendingRequestDeadline({ requestedAt: subscriber.requestedAt, request: { expiresAt: subscriber.requestExpiresAt, firstAcceptedAt: input.now } }),
          } });
        }
      }
      if (input.result.status === "failed" && (input.result.code === "RATE_LIMITED" || input.result.code === "AUTHENTICATION")) {
        await tx.newsletterWorkerState.update({ where: { id: "default" }, data: {
          pauseCode: input.result.code, pausedFingerprint: input.fingerprint,
          pausedUntil: input.result.code === "RATE_LIMITED" ? new Date(input.now.getTime() + (input.result.retryAfterSeconds ?? 60) * 1000) : null,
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
