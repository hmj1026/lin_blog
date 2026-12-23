import type { Prisma } from "@prisma/client";
import { NewsletterDeliveryBusy } from "../../application/delivery-coordination";

/** 全域 worker row 同時序列化配額／HTTP 起始時間；所有交易採 state → subscription → job 的鎖順序。 */
export async function lockState(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`INSERT INTO "NewsletterWorkerState" ("id") VALUES ('default') ON CONFLICT ("id") DO NOTHING`;
  await tx.$queryRaw`SELECT "id" FROM "NewsletterWorkerState" WHERE "id" = 'default' FOR UPDATE`;
  return tx.newsletterWorkerState.findUniqueOrThrow({ where: { id: "default" } });
}

/** 等待並鎖定單一 NewsletterSubscription row；須在 lockState 之後、lockDeliveryJob 之前取得。 */
export async function lockSubscription(tx: Prisma.TransactionClient, id: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Subscriber" WHERE "id" = ${id} FOR UPDATE`;
}

/** 依 id 順序一次鎖定多個 NewsletterSubscription row，避免逐筆往返；鎖順序位置與 lockSubscription 相同。 */
export async function lockSubscriptions(tx: Prisma.TransactionClient, ids: string[]): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Subscriber" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;
}

/** 等待並鎖定單一寄送工作 row；鎖順序的最後一層。 */
export async function lockDeliveryJob(tx: Prisma.TransactionClient, id: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "NewsletterDeliveryJob" WHERE "id" = ${id} FOR UPDATE`;
}

/**
 * 仍有未到期 lease 的 SENDING 工作時拋出 NewsletterDeliveryBusy，由交易外的 afterActiveDelivery 重試。
 * 呼叫端須已持有相關 row 鎖；省略 subscriptionId 代表檢查全站。
 */
export async function assertNoActiveDelivery(tx: Prisma.TransactionClient, subscriptionId?: string): Promise<void> {
  const active = await tx.newsletterDeliveryJob.count({ where: { subscriptionId, status: "SENDING", leaseExpiresAt: { gt: new Date() } } });
  if (active) throw new NewsletterDeliveryBusy();
}
