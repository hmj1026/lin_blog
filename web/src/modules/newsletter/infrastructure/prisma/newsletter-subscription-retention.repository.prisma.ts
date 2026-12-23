import { lockState } from "./delivery-locks";
/** Newsletter retention 的 bounded PostgreSQL 實作。 */
import type { Prisma } from "@prisma/client";
import { ONLINE_RETENTION_DAYS, REQUEST_DAY_MS } from "../../domain/request-policy";
import { prisma } from "@/lib/db";
import { CREDENTIAL_DELIVERY_COOLDOWN_MS } from "../credentials/newsletter-credential";
import type { NewsletterSubscriptionRetentionRepository } from "../../application/ports";

/** 將批次大小收斂至可預測的安全範圍。 */
function boundedTake(take: number): number {
  if (!Number.isFinite(take)) return 100;
  return Math.min(1_000, Math.max(1, Math.trunc(take)));
}

/** 以已保存的 UNKNOWN confirmation 最早 attempt 修復遺漏錨點，不延長原保存承諾。 */
async function repairMissingPossibleAcceptanceAnchors(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`
    WITH anchors AS (
      SELECT job."subscriberId", job."requestId", MIN(job."firstAttemptAt") AS "firstAttemptAt"
      FROM "NewsletterDeliveryJob" AS job
      WHERE job."purpose" = 'confirmation'
        AND job."status" = 'UNKNOWN'
        AND job."uncertain" = true
        AND job."subscriberId" IS NOT NULL
        AND job."requestId" IS NOT NULL
        AND job."firstAttemptAt" IS NOT NULL
      GROUP BY job."subscriberId", job."requestId"
    )
    UPDATE "Subscriber" AS subscriber
    SET
      "requestFirstAcceptedAt" = anchors."firstAttemptAt",
      "requestExpiresAt" = LEAST(
        subscriber."requestExpiresAt",
        anchors."firstAttemptAt" + ${ONLINE_RETENTION_DAYS * REQUEST_DAY_MS} * INTERVAL '1 millisecond'
      )
    FROM anchors
    WHERE subscriber."id" = anchors."subscriberId"
      AND subscriber."status" = 'PENDING'
      AND subscriber."requestId" = anchors."requestId"
      AND subscriber."requestExpiresAt" IS NOT NULL
      AND subscriber."requestFirstAcceptedAt" IS NULL
  `;
}

export const newsletterSubscriptionRetentionRepositoryPrisma: NewsletterSubscriptionRetentionRepository = {
  async startHeldRetention(now) {
    const { count } = await prisma.newsletterSubscription.updateMany({ where: { retentionHeld: true, status: "PENDING" }, data: { retentionHeld: false, requestedAt: now } });
    return count;
  },

  async purgeExpiredPending(params) {
    const legacyCutoff = new Date(params.now.getTime() - ONLINE_RETENTION_DAYS * REQUEST_DAY_MS);
    return prisma.$transaction(async tx => {
      await lockState(tx);
      await repairMissingPossibleAcceptanceAnchors(tx);
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
      WITH candidates AS (
        SELECT "id"
        FROM "Subscriber"
        WHERE "status" = 'PENDING'
          AND NOT "retentionHeld"
          AND NOT EXISTS (SELECT 1 FROM "NewsletterDeliveryJob" AS job WHERE job."subscriberId" = "Subscriber"."id" AND job."status" = 'SENDING' AND job."leaseExpiresAt" > ${params.now})
          AND (("requestExpiresAt" IS NOT NULL AND "requestExpiresAt" <= ${params.now})
            OR ("requestFirstAcceptedAt" IS NOT NULL AND "requestFirstAcceptedAt" <= ${legacyCutoff})
            OR ("requestExpiresAt" IS NULL AND "requestedAt" <= ${legacyCutoff}))
        ORDER BY "requestedAt" ASC, "id" ASC
        LIMIT ${boundedTake(params.take)}
        FOR UPDATE SKIP LOCKED
      )
      DELETE FROM "Subscriber" AS subscriber
      USING candidates
      WHERE subscriber."id" = candidates."id"
      RETURNING subscriber."id"
    `;
      return rows.length;
    });
  },

  async clearExpiredCredentials(params) {
    // 過期憑證仍不可使用；保留中繼資料至冷卻結束，避免清理提前允許重寄。
    const deliveryRequestedBefore = new Date(
      params.expiredBefore.getTime() - CREDENTIAL_DELIVERY_COOLDOWN_MS
    );
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      WITH candidates AS (
        SELECT "id"
        FROM "Subscriber"
        WHERE ("confirmationExpiresAt" < ${params.expiredBefore}
          AND "confirmationDeliveryRequestedAt" <= ${deliveryRequestedBefore})
           OR ("managementExpiresAt" < ${params.expiredBefore}
          AND "managementDeliveryRequestedAt" <= ${deliveryRequestedBefore})
        ORDER BY LEAST(
          COALESCE("confirmationExpiresAt", 'infinity'::timestamp),
          COALESCE("managementExpiresAt", 'infinity'::timestamp)
        ) ASC, "id" ASC
        LIMIT ${boundedTake(params.take)}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "Subscriber" AS subscriber
      SET
        "confirmationTokenHash" = CASE
          WHEN subscriber."confirmationExpiresAt" < ${params.expiredBefore}
            AND subscriber."confirmationDeliveryRequestedAt" <= ${deliveryRequestedBefore} THEN NULL
          ELSE subscriber."confirmationTokenHash"
        END,
        "confirmationNonce" = CASE
          WHEN subscriber."confirmationExpiresAt" < ${params.expiredBefore}
            AND subscriber."confirmationDeliveryRequestedAt" <= ${deliveryRequestedBefore} THEN NULL
          ELSE subscriber."confirmationNonce"
        END,
        "confirmationIssuedAt" = CASE
          WHEN subscriber."confirmationExpiresAt" < ${params.expiredBefore}
            AND subscriber."confirmationDeliveryRequestedAt" <= ${deliveryRequestedBefore} THEN NULL
          ELSE subscriber."confirmationIssuedAt"
        END,
        "confirmationExpiresAt" = CASE
          WHEN subscriber."confirmationExpiresAt" < ${params.expiredBefore}
            AND subscriber."confirmationDeliveryRequestedAt" <= ${deliveryRequestedBefore} THEN NULL
          ELSE subscriber."confirmationExpiresAt"
        END,
        "confirmationDeliveryRequestedAt" = CASE
          WHEN subscriber."confirmationExpiresAt" < ${params.expiredBefore}
            AND subscriber."confirmationDeliveryRequestedAt" <= ${deliveryRequestedBefore} THEN NULL
          ELSE subscriber."confirmationDeliveryRequestedAt"
        END,
        "managementTokenHash" = CASE
          WHEN subscriber."managementExpiresAt" < ${params.expiredBefore}
            AND subscriber."managementDeliveryRequestedAt" <= ${deliveryRequestedBefore} THEN NULL
          ELSE subscriber."managementTokenHash"
        END,
        "managementNonce" = CASE
          WHEN subscriber."managementExpiresAt" < ${params.expiredBefore}
            AND subscriber."managementDeliveryRequestedAt" <= ${deliveryRequestedBefore} THEN NULL
          ELSE subscriber."managementNonce"
        END,
        "managementIssuedAt" = CASE
          WHEN subscriber."managementExpiresAt" < ${params.expiredBefore}
            AND subscriber."managementDeliveryRequestedAt" <= ${deliveryRequestedBefore} THEN NULL
          ELSE subscriber."managementIssuedAt"
        END,
        "managementExpiresAt" = CASE
          WHEN subscriber."managementExpiresAt" < ${params.expiredBefore}
            AND subscriber."managementDeliveryRequestedAt" <= ${deliveryRequestedBefore} THEN NULL
          ELSE subscriber."managementExpiresAt"
        END,
        "managementDeliveryRequestedAt" = CASE
          WHEN subscriber."managementExpiresAt" < ${params.expiredBefore}
            AND subscriber."managementDeliveryRequestedAt" <= ${deliveryRequestedBefore} THEN NULL
          ELSE subscriber."managementDeliveryRequestedAt"
        END,
        "updatedAt" = CURRENT_TIMESTAMP
      FROM candidates
      WHERE subscriber."id" = candidates."id"
      RETURNING subscriber."id"
    `;
    return rows.length;
  },
};
