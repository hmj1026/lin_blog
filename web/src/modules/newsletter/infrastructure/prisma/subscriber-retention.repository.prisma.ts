import { lockState } from "./delivery.repository.prisma";
/** Newsletter retention 的 bounded PostgreSQL 實作。 */
import { ONLINE_RETENTION_DAYS, REQUEST_DAY_MS } from "../../domain/request-policy";
import { prisma } from "@/lib/db";
import { CREDENTIAL_DELIVERY_COOLDOWN_MS } from "../credentials/newsletter-credential";
import type { SubscriberRetentionRepository } from "../../application/ports";

/** 將批次大小收斂至可預測的安全範圍。 */
function boundedTake(take: number): number {
  if (!Number.isFinite(take)) return 100;
  return Math.min(1_000, Math.max(1, Math.trunc(take)));
}

export const subscriberRetentionRepositoryPrisma: SubscriberRetentionRepository = {
  async purgeExpiredPending(params) {
    const legacyCutoff = new Date(params.now.getTime() - ONLINE_RETENTION_DAYS * REQUEST_DAY_MS);
    return prisma.$transaction(async tx => {
      await lockState(tx);
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
      WITH candidates AS (
        SELECT "id"
        FROM "Subscriber"
        WHERE "status" = 'PENDING'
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
