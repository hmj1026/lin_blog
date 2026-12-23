import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { NewsletterSubscriptionMutation } from "../../application/ports";
import { suppressNewDelivery } from "../../domain/delivery-policy";

/** 呼叫端已鎖定 NewsletterSubscription；在同一交易內協調初次工作、待辦與讀者重寄。 */
export async function enqueueSubscriptionDelivery(tx: Prisma.TransactionClient, mutation: NewsletterSubscriptionMutation<unknown>): Promise<void> {
  const request = mutation.deliveryRequest;
  if (!request) return;
  const subscription = mutation.record;
  const initialKey = request.purpose === "confirmation" && !subscription.request?.firstAcceptedAt && !subscription.request?.initialDeliveryId ? `confirmation:${subscription.request?.id ?? subscription.id + ':' + subscription.requestedAt.toISOString()}` : null;
  const latest = await tx.newsletterDeliveryJob.findFirst({
    where: { subscriptionId: subscription.id, purpose: request.purpose, requestId: subscription.request?.id ?? null, confirmedAt: request.purpose === "management" ? subscription.confirmedAt : null },
    orderBy: { requestedAt: "desc" },
  });
  if (suppressNewDelivery(latest, request.requestedAt)) return;
  const existingInitial = initialKey ? await tx.newsletterDeliveryJob.findUnique({ where: { initialKey }, select: { id: true } }) : null;
  const id = randomUUID();
  await tx.newsletterDeliveryJob.create({ data: {
    batchId: request.batchId, id, subscriptionId: subscription.id, purpose: request.purpose,
    requestId: subscription.request?.id ?? null, confirmedAt: request.purpose === "management" ? subscription.confirmedAt : null,
    initialKey: existingInitial ? null : initialKey,
    requestedAt: request.requestedAt, nextAttemptAt: request.requestedAt,
    idempotencyKey: `newsletter/${id}`,
  } });
  if (initialKey && subscription.request) await tx.newsletterSubscription.update({ where: { id: subscription.id }, data: { requestInitialDeliveryId: existingInitial?.id ?? id } });
}

/**
 * 為已鎖定且已核對為 ELIGIBLE 的當輪一次建立初次確認工作；資格保證沒有既有初次工作。
 * 查詢次數固定，不隨人數增加，供補寄批次在持有全域鎖時使用。
 */
export async function enqueueInitialConfirmations(tx: Prisma.TransactionClient, input: {
  batchId: string; requestedAt: Date; recipients: ReadonlyArray<{ subscriptionId: string; requestId: string }>;
}): Promise<void> {
  if (!input.recipients.length) return;
  const jobs = input.recipients.map(({ subscriptionId, requestId }) => {
    const id = randomUUID();
    return { id, batchId: input.batchId, subscriptionId, purpose: "confirmation", requestId, initialKey: `confirmation:${requestId}`,
      requestedAt: input.requestedAt, nextAttemptAt: input.requestedAt, idempotencyKey: `newsletter/${id}` };
  });
  await tx.newsletterDeliveryJob.createMany({ data: jobs });
  await tx.$executeRaw`
    UPDATE "Subscriber" subscriber SET "requestInitialDeliveryId" = job."id", "updatedAt" = job."requestedAt"
    FROM "NewsletterDeliveryJob" job
    WHERE job."id" = ANY(${jobs.map((job) => job.id)}) AND subscriber."id" = job."subscriberId"
  `;
}
