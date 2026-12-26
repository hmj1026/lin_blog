import { classifyBackfillSubscription } from "./backfill-eligibility";
import type { TransactionalEmailMessage, NewsletterSubscriptionRecord } from "./ports";
import type { DeliveryJobRecord, DeliveryRuntime, DispatchPreparation } from "./delivery-ports";
import { DELIVERY_COOLDOWN_MS, isWithinDeliveryRetryWindow } from "../domain/delivery-policy";
import { getPendingRequestDeadline } from "../domain/request-policy";
import { buildNewsletterActionUrl, renderNewsletterTestEmail, renderNewsletterTransactionalEmail } from "./email-templates";

/** 自動與手動重試共用資格、期限與同 payload 檢查，不簽發替代 token。 */
export function prepareNewsletterDelivery(input: {
  job: DeliveryJobRecord; subscription: NewsletterSubscriptionRecord | null; runtime: DeliveryRuntime; now: Date;
  hashPayload: (message: TransactionalEmailMessage) => string;
}): DispatchPreparation {
  const { job, subscription, runtime, now } = input;
  const siteName = job.siteName ?? runtime.context.siteName;
  const retry = job.attempts > 0;
  if (retry && !isWithinDeliveryRetryWindow(job, now)) return { kind: "cancel", code: "RETRY_WINDOW_EXPIRED" };
  if (job.uncertain && !runtime.sender.idempotent) return { kind: "cancel", code: "RETRY_UNSAFE" };
  if (job.configurationFingerprint && job.configurationFingerprint !== runtime.fingerprint) return { kind: "cancel", code: "PAYLOAD_CHANGED" };
  if (job.purpose === "test") {
    if (!runtime.testRecipient) return { kind: "cancel", code: "INELIGIBLE" };
    const message = renderNewsletterTestEmail(runtime.testRecipient, siteName);
    const payloadFingerprint = input.hashPayload(message);
    if (retry && payloadFingerprint !== job.payloadFingerprint) return { kind: "cancel", code: "PAYLOAD_CHANGED" };
    return { kind: "ready", message, siteName, credential: null, payloadFingerprint };
  }
  const purpose = job.purpose;
  if (!subscription || purpose !== "confirmation" && purpose !== "management") return { kind: "cancel", code: "INELIGIBLE" };
  if (job.requestId !== (subscription.request?.id ?? null)
    || (purpose === "confirmation" ? subscription.status !== "PENDING" : subscription.status !== "CONFIRMED" || subscription.confirmedAt?.getTime() !== job.confirmedAt?.getTime())) return { kind: "cancel", code: "INELIGIBLE" };
  if (purpose === "confirmation" && getPendingRequestDeadline(subscription) <= now) return { kind: "cancel", code: "REQUEST_EXPIRED" };
  if (job.batchId && classifyBackfillSubscription(subscription, { now, expectedRequestId: job.requestId ?? undefined, ownedInitialJobId: job.id, hasPendingWork: false }) !== "ELIGIBLE") return { kind: "cancel", code: "REQUEST_EXPIRED" };
  const existing = purpose === "confirmation" ? subscription.confirmationCredential : subscription.managementCredential;
  let token: string;
  let credential;
  if (retry) {
    if (!existing || existing.expiresAt <= now) return { kind: "cancel", code: "TOKEN_EXPIRED" };
    if (existing.tokenHash !== job.credentialTokenHash || existing.nonce !== job.credentialNonce || existing.issuedAt.getTime() !== job.credentialIssuedAt?.getTime() || existing.expiresAt.getTime() !== job.credentialExpiresAt?.getTime()) return { kind: "cancel", code: "PAYLOAD_CHANGED" };
    token = runtime.credentialService.reconstruct({ purpose, subscriptionId: subscription.id, credential: existing });
    if (runtime.credentialService.hashToken(token) !== job.credentialTokenHash) return { kind: "cancel", code: "PAYLOAD_CHANGED" };
    credential = existing;
  } else {
    const prepared = runtime.credentialService.prepareDelivery({ purpose, subscriptionId: subscription.id, existing });
    if (prepared.action === "suppressed") return { kind: "defer", until: new Date(existing!.deliveryRequestedAt.getTime() + DELIVERY_COOLDOWN_MS) };
    token = prepared.token;
    credential = prepared.credential;
  }
  const message = renderNewsletterTransactionalEmail({ siteName, purpose, to: subscription.email, actionUrl: buildNewsletterActionUrl({ siteUrl: runtime.context.siteUrl, purpose, token }), privacyEmail: runtime.context.privacyEmail });
  const payloadFingerprint = input.hashPayload(message);
  if (retry && payloadFingerprint !== job.payloadFingerprint) return { kind: "cancel", code: "PAYLOAD_CHANGED" };
  return { kind: "ready", message, siteName, credential, payloadFingerprint };
}
