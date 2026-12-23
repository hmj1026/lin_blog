import type { NewsletterSubscriptionRecord } from "./ports";
import { classifyBackfillCandidate } from "../domain/backfill-policy";

/** 開始、恢復與傳輸以相同政策檢查當輪，自己的初次工作不算重複。 */
export function classifyBackfillSubscription(subscription: NewsletterSubscriptionRecord, input: { now: Date; expectedRequestId?: string; ownedInitialJobId?: string; hasPendingWork: boolean }) {
  const request = subscription.request;
  return classifyBackfillCandidate({ subscriptionId: subscription.id, requestId: request?.id ?? null, status: subscription.status, requestedAt: subscription.requestedAt,
    source: request?.source ?? null, noticeVersion: request?.noticeVersion ?? null, retentionDays: request?.retentionDays ?? null,
    expiresAt: request?.expiresAt ?? null, firstAcceptedAt: request?.firstAcceptedAt ?? null, initialDeliveryId: request?.initialDeliveryId ?? null,
    hasPendingWork: input.hasPendingWork,
  }, input);
}
