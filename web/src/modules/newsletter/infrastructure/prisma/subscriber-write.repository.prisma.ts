/** `SubscriberWriteRepository` 的 Prisma transaction 實作。 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { enqueueSubscriberDelivery } from "./delivery-enqueue";
import { afterActiveDelivery, NewsletterDeliveryBusy } from "../../application/delivery-coordination";
import type {
  NewsletterCredentialPurpose,
  SubscriberMutation,
  SubscriberRecord,
  SubscriberWriteRepository,
} from "../../application/ports";
import {
  subscriberRecordSelect,
  toSubscriberPersistenceData,
  toSubscriberRecord,
} from "./mappers";

/** 以正規化 Email 的 64-bit hash 序列化不存在與既有 row 的同一交易邊界。 */
async function lockSubscriberEmail(tx: Prisma.TransactionClient, email: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${email}, 8675309))`;
}

/** 在同一 transaction 內先鎖定既有 Email row，再讀取完整 Subscriber aggregate。 */
async function readSubscriberByEmail(
  tx: Prisma.TransactionClient,
  email: string
): Promise<SubscriberRecord | null> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Subscriber"
    WHERE "email" = ${email}
    FOR UPDATE
  `;
  const subscriberId = rows[0]?.id;
  if (!subscriberId) return null;

  const row = await tx.subscriber.findUnique({
    where: { id: subscriberId },
    select: subscriberRecordSelect,
  });
  return row ? toSubscriberRecord(row) : null;
}

/** 將 mutation 產生的下一狀態完整寫回目前 row。 */
async function updateSubscriber<Result>(
  tx: Prisma.TransactionClient,
  mutation: SubscriberMutation<Result>
): Promise<Result> {
  await tx.subscriber.update({
    where: { id: mutation.record.id },
    data: toSubscriberPersistenceData(mutation.record),
    select: { id: true },
  });
  await enqueueSubscriberDelivery(tx, mutation);
  return mutation.result;
}

/** 依用途鎖定 credential hash 對應 row；hash 不存在時不洩漏其他狀態。 */
async function lockSubscriberByCredential(
  tx: Prisma.TransactionClient,
  purpose: NewsletterCredentialPurpose,
  tokenHash: string
): Promise<string | null> {
  const rows =
    purpose === "confirmation"
      ? await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "Subscriber"
          WHERE "confirmationTokenHash" = ${tokenHash}
          FOR UPDATE
        `
      : await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "Subscriber"
          WHERE "managementTokenHash" = ${tokenHash}
          FOR UPDATE
        `;
  return rows[0]?.id ?? null;
}

export const subscriberWriteRepositoryPrisma: SubscriberWriteRepository = {
  async transactByEmail(params) {
    return prisma.$transaction(async (tx) => {
      await lockSubscriberEmail(tx, params.email);
      const existing = await readSubscriberByEmail(tx, params.email);
      const mutation = params.mutate(existing);

      if (!existing) {
        await tx.subscriber.create({
          data: { id: params.createId, ...toSubscriberPersistenceData(mutation.record) },
          select: { id: true },
        });
        await enqueueSubscriberDelivery(tx, mutation);
        return mutation.result;
      }

      return updateSubscriber(tx, mutation);
    });
  },

  async transactExistingByEmail(params) {
    return prisma.$transaction(async (tx) => {
      await lockSubscriberEmail(tx, params.email);
      const existing = await readSubscriberByEmail(tx, params.email);
      if (!existing) return null;
      return updateSubscriber(tx, params.mutate(existing));
    });
  },

  async transactByCredential(params) {
    return afterActiveDelivery(() => prisma.$transaction(async (tx) => {
      const subscriberId = await lockSubscriberByCredential(tx, params.purpose, params.tokenHash);
      if (!subscriberId) return null;
      if (await tx.newsletterDeliveryJob.count({ where: { subscriberId, status: "SENDING", leaseExpiresAt: { gt: new Date() } } })) throw new NewsletterDeliveryBusy();

      const row = await tx.subscriber.findUnique({
        where: { id: subscriberId },
        select: subscriberRecordSelect,
      });
      if (!row) {
        throw new Error("Locked newsletter subscriber disappeared before mutation");
      }
      return updateSubscriber(tx, params.mutate(toSubscriberRecord(row)));
    }));
  },
};
