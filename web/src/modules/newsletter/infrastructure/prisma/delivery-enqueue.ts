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
