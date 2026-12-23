/** `NewsletterSubscriptionWriteRepository` 的 Prisma transaction 實作。 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { enqueueSubscriptionDelivery } from "./delivery-enqueue";
import { afterActiveDelivery } from "../../application/delivery-coordination";
import { assertNoActiveDelivery } from "./delivery-locks";
import type {
  NewsletterCredentialPurpose,
  NewsletterSubscriptionMutation,
  NewsletterSubscriptionRecord,
  NewsletterSubscriptionWriteRepository,
} from "../../application/ports";
import {
  newsletterSubscriptionRecordSelect,
  toNewsletterSubscriptionPersistenceData,
  toNewsletterSubscriptionRecord,
} from "./mappers";

/** 以正規化 Email 的 64-bit hash 序列化不存在與既有 row 的同一交易邊界。 */
async function lockSubscriptionEmail(tx: Prisma.TransactionClient, email: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${email}, 8675309))`;
}

/** 在同一 transaction 內先鎖定既有 Email row，再讀取完整 NewsletterSubscription aggregate。 */
async function readSubscriptionByEmail(
  tx: Prisma.TransactionClient,
  email: string
): Promise<NewsletterSubscriptionRecord | null> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Subscriber"
    WHERE "email" = ${email}
    FOR UPDATE
  `;
  const subscriptionId = rows[0]?.id;
  if (!subscriptionId) return null;

  const row = await tx.newsletterSubscription.findUnique({
    where: { id: subscriptionId },
    select: newsletterSubscriptionRecordSelect,
  });
  return row ? toNewsletterSubscriptionRecord(row) : null;
}

/** 將 mutation 產生的下一狀態完整寫回目前 row。 */
async function updateSubscription<Result>(
  tx: Prisma.TransactionClient,
  mutation: NewsletterSubscriptionMutation<Result>
): Promise<Result> {
  await tx.newsletterSubscription.update({
    where: { id: mutation.record.id },
    data: toNewsletterSubscriptionPersistenceData(mutation.record),
    select: { id: true },
  });
  await enqueueSubscriptionDelivery(tx, mutation);
  return mutation.result;
}

/** 依用途鎖定 credential hash 對應 row；hash 不存在時不洩漏其他狀態。 */
async function lockSubscriptionByCredential(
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

export const newsletterSubscriptionWriteRepositoryPrisma: NewsletterSubscriptionWriteRepository = {
  async transactByEmail(params) {
    return prisma.$transaction(async (tx) => {
      await lockSubscriptionEmail(tx, params.email);
      const existing = await readSubscriptionByEmail(tx, params.email);
      const mutation = params.mutate(existing);

      if (!existing) {
        await tx.newsletterSubscription.create({
          data: { id: params.createId, ...toNewsletterSubscriptionPersistenceData(mutation.record) },
          select: { id: true },
        });
        await enqueueSubscriptionDelivery(tx, mutation);
        return mutation.result;
      }

      return updateSubscription(tx, mutation);
    });
  },

  async transactExistingByEmail(params) {
    return prisma.$transaction(async (tx) => {
      await lockSubscriptionEmail(tx, params.email);
      const existing = await readSubscriptionByEmail(tx, params.email);
      if (!existing) return null;
      return updateSubscription(tx, params.mutate(existing));
    });
  },

  async transactByCredential(params) {
    return afterActiveDelivery(() => prisma.$transaction(async (tx) => {
      const subscriptionId = await lockSubscriptionByCredential(tx, params.purpose, params.tokenHash);
      if (!subscriptionId) return null;
      await assertNoActiveDelivery(tx, subscriptionId);

      const row = await tx.newsletterSubscription.findUnique({
        where: { id: subscriptionId },
        select: newsletterSubscriptionRecordSelect,
      });
      if (!row) {
        throw new Error("寫入前找不到已鎖定的電子報訂閱關係");
      }
      return updateSubscription(tx, params.mutate(toNewsletterSubscriptionRecord(row)));
    }));
  },
};
