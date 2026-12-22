import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { SubscriberMutation } from "../../application/ports";
import { suppressNewDelivery } from "../../domain/delivery-policy";

/** 呼叫端已鎖定 Subscriber；在同一交易內協調初次工作、待辦與讀者重寄。 */
export async function enqueueSubscriberDelivery(tx: Prisma.TransactionClient, mutation: SubscriberMutation<unknown>): Promise<void> {
  const request = mutation.deliveryRequest;
  if (!request) return;
  const subscriber = mutation.record;
  const initialKey = request.purpose === "confirmation" && !subscriber.request?.firstAcceptedAt && !subscriber.request?.initialDeliveryId ? `confirmation:${subscriber.request?.id ?? subscriber.id + ':' + subscriber.requestedAt.toISOString()}` : null;
  const latest = await tx.newsletterDeliveryJob.findFirst({
    where: { subscriberId: subscriber.id, purpose: request.purpose, requestId: subscriber.request?.id ?? null, confirmedAt: request.purpose === "management" ? subscriber.confirmedAt : null },
    orderBy: { requestedAt: "desc" },
  });
  if (suppressNewDelivery(latest, request.requestedAt)) return;
  const existingInitial = initialKey ? await tx.newsletterDeliveryJob.findUnique({ where: { initialKey }, select: { id: true } }) : null;
  const id = randomUUID();
  await tx.newsletterDeliveryJob.create({ data: {
    batchId: request.batchId, id, subscriberId: subscriber.id, purpose: request.purpose,
    requestId: subscriber.request?.id ?? null, confirmedAt: request.purpose === "management" ? subscriber.confirmedAt : null,
    initialKey: existingInitial ? null : initialKey,
    requestedAt: request.requestedAt, nextAttemptAt: request.requestedAt,
    idempotencyKey: `newsletter/${id}`,
  } });
  if (initialKey && subscriber.request) await tx.subscriber.update({ where: { id: subscriber.id }, data: { requestInitialDeliveryId: existingInitial?.id ?? id } });
}

/**
 * 為已鎖定且已核對為 ELIGIBLE 的當輪一次建立初次確認工作；資格保證沒有既有初次工作。
 * 查詢次數固定，不隨人數增加，供補寄批次在持有全域鎖時使用。
 */
export async function enqueueInitialConfirmations(tx: Prisma.TransactionClient, input: {
  batchId: string; requestedAt: Date; recipients: ReadonlyArray<{ subscriberId: string; requestId: string }>;
}): Promise<void> {
  if (!input.recipients.length) return;
  const jobs = input.recipients.map(({ subscriberId, requestId }) => {
    const id = randomUUID();
    return { id, batchId: input.batchId, subscriberId, purpose: "confirmation", requestId, initialKey: `confirmation:${requestId}`,
      requestedAt: input.requestedAt, nextAttemptAt: input.requestedAt, idempotencyKey: `newsletter/${id}` };
  });
  await tx.newsletterDeliveryJob.createMany({ data: jobs });
  await tx.$executeRaw`
    UPDATE "Subscriber" subscriber SET "requestInitialDeliveryId" = job."id", "updatedAt" = job."requestedAt"
    FROM "NewsletterDeliveryJob" job
    WHERE job."id" = ANY(${jobs.map((job) => job.id)}) AND subscriber."id" = job."subscriberId"
  `;
}
