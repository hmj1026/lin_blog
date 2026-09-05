import type { SubscriberRecord } from "./ports";
import { classifyBackfillCandidate } from "../domain/backfill-policy";

/** 開始、恢復與傳輸以相同政策檢查當輪，自己的初次工作不算重複。 */
export function classifyBackfillSubscriber(subscriber: SubscriberRecord, input: { now: Date; expectedRequestId?: string; ownedInitialJobId?: string; hasPendingWork: boolean }) {
  const request = subscriber.request;
  return classifyBackfillCandidate({ subscriberId: subscriber.id, requestId: request?.id ?? null, status: subscriber.status, requestedAt: subscriber.requestedAt,
    source: request?.source ?? null, noticeVersion: request?.noticeVersion ?? null, retentionDays: request?.retentionDays ?? null,
    expiresAt: request?.expiresAt ?? null, firstAcceptedAt: request?.firstAcceptedAt ?? null, initialDeliveryId: request?.initialDeliveryId ?? null,
    hasPendingWork: input.hasPendingWork,
  }, input);
}
