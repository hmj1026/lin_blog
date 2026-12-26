import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { DeliveryJobRecord, DeliveryRuntime } from "@/modules/newsletter/application/delivery-ports";
import { prepareNewsletterDelivery } from "@/modules/newsletter/application/delivery-preparation";
import type { NewsletterCredential, NewsletterSubscriptionRecord, SubscriptionRequest, TransactionalEmailMessage } from "@/modules/newsletter/application/ports";
import { DEFERRED_NOTICE_VERSION } from "@/modules/newsletter/domain/request-policy";
import { createNewsletterCredentialService } from "@/modules/newsletter/infrastructure/credentials/newsletter-credential";

const NOW = new Date("2026-09-10T12:00:00Z");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const at = (offset: number) => new Date(NOW.getTime() + offset);
const hashPayload = (message: TransactionalEmailMessage) => createHash("sha256").update(JSON.stringify(message)).digest("hex");
const serviceAt = (now: Date) => createNewsletterCredentialService({ secret: "unit-test-secret-with-at-least-32-characters", now: () => now });

const runtime: DeliveryRuntime = {
  testRecipient: "admin@example.test", fingerprint: "configuration", context: { siteName: "舊站", siteUrl: "https://example.test", privacyEmail: "privacy@example.test" },
  credentialService: serviceAt(NOW), sender: { idempotent: true, send: async () => ({ status: "sent" }) },
};
const request: SubscriptionRequest = {
  id: "request", source: "DEFERRED", noticeVersion: DEFERRED_NOTICE_VERSION, retentionDays: 180, expiresAt: at(180 * DAY), firstAcceptedAt: null, initialDeliveryId: "job",
};
const pending: NewsletterSubscriptionRecord = {
  request, id: "subscription", name: null, email: "reader@example.test", status: "PENDING", createdAt: at(-DAY), requestedAt: at(-DAY), confirmedAt: null,
  lastUnsubscribedAt: null, consentNoticeVersion: DEFERRED_NOTICE_VERSION, confirmationCredential: null, managementCredential: null,
};
const confirmed: NewsletterSubscriptionRecord = { ...pending, status: "CONFIRMED", confirmedAt: at(-DAY) };
const queued: DeliveryJobRecord = {
  batchId: null, id: "job", subscriptionId: "subscription", purpose: "confirmation", requestId: "request", confirmedAt: null, status: "QUEUED",
  firstAttemptAt: null, lastAttemptAt: null, nextAttemptAt: null, quotaReservedAt: null, uncertain: false, errorCode: null, idempotencyKey: "key", attempts: 0,
  siteName: null, configurationFingerprint: null, payloadFingerprint: null, credentialNonce: null, credentialIssuedAt: null, credentialExpiresAt: null, credentialTokenHash: null,
};

/** 以固定時間執行寄送準備。 */
function prepare(job: Partial<DeliveryJobRecord> = {}, subscription: NewsletterSubscriptionRecord | null = pending, change: Partial<DeliveryRuntime> = {}) {
  return prepareNewsletterDelivery({ job: { ...queued, ...job }, subscription, runtime: { ...runtime, ...change }, now: NOW, hashPayload });
}

/** 模擬首次嘗試已簽發憑證並記錄 payload 的重試工作。 */
function attempted() {
  const issued = serviceAt(at(-5 * MINUTE)).issue({ purpose: "confirmation", subscriptionId: pending.id });
  const subscription = { ...pending, confirmationCredential: issued.credential };
  const first = prepareNewsletterDelivery({
    job: queued, subscription: pending, now: at(-5 * MINUTE), hashPayload,
    runtime: { ...runtime, credentialService: { ...runtime.credentialService, prepareDelivery: () => ({ action: "issued", ...issued }) } },
  });
  if (first.kind !== "ready") throw new Error("fixture must be ready");
  const job: Partial<DeliveryJobRecord> = {
    status: "RETRYABLE", attempts: 1, firstAttemptAt: at(-5 * MINUTE), configurationFingerprint: "configuration", siteName: first.siteName, payloadFingerprint: first.payloadFingerprint,
    credentialNonce: issued.credential.nonce, credentialIssuedAt: issued.credential.issuedAt, credentialExpiresAt: issued.credential.expiresAt, credentialTokenHash: issued.credential.tokenHash,
  };
  return { job, subscription, first, credential: issued.credential };
}

describe("First newsletter delivery", () => {
  it("issues a confirmation link whose token matches the stored hash", () => {
    const result = prepare();
    if (result.kind !== "ready") throw new Error(`expected ready, received ${result.kind}`);
    const token = result.message.text.match(/https:\/\/example\.test\/newsletter\/confirm#([A-Za-z0-9_-]+)/)?.[1] ?? "";
    expect(result.message.to).toBe("reader@example.test");
    expect(runtime.credentialService.hashToken(token)).toBe(result.credential?.tokenHash);
    expect(result.payloadFingerprint).toBe(hashPayload(result.message));
  });

  it("sends a management link to the same confirmation of a confirmed reader", () => {
    const result = prepare({ purpose: "management", confirmedAt: at(-DAY) }, confirmed);
    expect(result).toMatchObject({ kind: "ready", message: { text: expect.stringContaining("https://example.test/newsletter/manage#") } });
  });

  it("defers until the cooldown of a recent credential ends", () => {
    const { credential } = serviceAt(at(-MINUTE)).issue({ purpose: "confirmation", subscriptionId: pending.id });
    expect(prepare({}, { ...pending, confirmationCredential: credential })).toEqual({ kind: "defer", until: at(9 * MINUTE) });
  });

  it.each<[string, Partial<DeliveryJobRecord>, NewsletterSubscriptionRecord | null]>([
    ["a removed reader", {}, null],
    ["an unsupported purpose", { purpose: "digest" }, pending],
    ["a replaced request", { requestId: "older" }, pending],
    ["a reader without request metadata", {}, { ...pending, request: null }],
    ["a confirmation for a confirmed reader", {}, confirmed],
    ["a management link for a pending reader", { purpose: "management" }, pending],
    ["a management link for an earlier confirmation", { purpose: "management", confirmedAt: at(-2 * DAY) }, confirmed],
  ])("cancels %s", (_label, job, subscription) => {
    expect(prepare(job, subscription)).toEqual({ kind: "cancel", code: "INELIGIBLE" });
  });

  it("cancels an expired request and a batch request with under 24 hours left", () => {
    const expiring = (expiresAt: Date) => ({ ...pending, request: { ...request, expiresAt } });
    expect(prepare({}, expiring(NOW))).toEqual({ kind: "cancel", code: "REQUEST_EXPIRED" });
    expect(prepare({ batchId: "batch" }, expiring(at(DAY - 1)))).toEqual({ kind: "cancel", code: "REQUEST_EXPIRED" });
    expect(prepare({ batchId: "batch" }, expiring(at(DAY))).kind).toBe("ready");
  });

  it("cancels when the configuration changed after the job was bound", () => {
    expect(prepare({ configurationFingerprint: "previous" })).toEqual({ kind: "cancel", code: "PAYLOAD_CHANGED" });
  });
});

describe("Newsletter delivery retry", () => {
  it("改名後確認信與測試信重試沿用原名稱，新工作使用新名稱", () => {
    const change = { context: { ...runtime.context, siteName: "新站" } };
    const { job, subscription, first } = attempted();
    expect(first).toMatchObject({ kind: "ready", siteName: "舊站" });
    expect(prepare(job, subscription, change)).toEqual(first);
    const test = { purpose: "test", subscriptionId: null, requestId: null };
    const original = prepare(test, null);
    if (original.kind !== "ready") throw new Error("測試信準備失敗");
    expect(prepare({ ...test, attempts: 1, firstAttemptAt: NOW, siteName: original.siteName, payloadFingerprint: original.payloadFingerprint }, null, change)).toEqual(original);
    for (const result of [prepare({}, pending, change), prepare(test, null, change)]) {
      expect(result).toMatchObject({ kind: "ready", siteName: "新站", message: { subject: expect.stringContaining("新站") } });
    }
  });

  it("reuses the original token and payload", () => {
    const { job, subscription, first } = attempted();
    expect(prepare(job, subscription)).toEqual(first);
  });

  it("cancels outside the retry window", () => {
    const { job, subscription } = attempted();
    expect(prepare({ ...job, firstAttemptAt: at(-23 * 60 * MINUTE) }, subscription)).toEqual({ kind: "cancel", code: "RETRY_WINDOW_EXPIRED" });
  });

  it("cancels when the credential is missing or expired", () => {
    const { job, subscription, credential } = attempted();
    expect(prepare(job, pending)).toEqual({ kind: "cancel", code: "TOKEN_EXPIRED" });
    expect(prepare(job, { ...subscription, confirmationCredential: { ...credential, expiresAt: NOW } })).toEqual({ kind: "cancel", code: "TOKEN_EXPIRED" });
  });

  it.each<[string, Partial<NewsletterCredential>]>([
    ["hash", { tokenHash: "other" }], ["nonce", { nonce: "other" }], ["issue time", { issuedAt: at(-6 * MINUTE) }], ["expiry", { expiresAt: at(DAY * 2) }],
  ])("cancels when the stored credential has another %s", (_label, change) => {
    const { job, subscription, credential } = attempted();
    expect(prepare(job, { ...subscription, confirmationCredential: { ...credential, ...change } })).toEqual({ kind: "cancel", code: "PAYLOAD_CHANGED" });
  });

  it("cancels when the signing secret no longer rebuilds the same token", () => {
    const { job, subscription } = attempted();
    const credentialService = createNewsletterCredentialService({ secret: "rotated-secret-with-at-least-32-characters", now: () => NOW });
    expect(prepare(job, subscription, { credentialService })).toEqual({ kind: "cancel", code: "PAYLOAD_CHANGED" });
  });

  it("cancels when the rendered message changed", () => {
    const { job, subscription } = attempted();
    expect(prepare(job, subscription, { context: { ...runtime.context, privacyEmail: "changed@example.test" } })).toEqual({ kind: "cancel", code: "PAYLOAD_CHANGED" });
  });
});

describe("Administrator test delivery", () => {
  const test = { purpose: "test", subscriptionId: null, requestId: null };

  it("sends only to the configured recipient, without a credential", () => {
    expect(prepare(test, null)).toMatchObject({ kind: "ready", credential: null, message: { to: "admin@example.test" } });
    expect(prepare(test, null, { testRecipient: undefined })).toEqual({ kind: "cancel", code: "INELIGIBLE" });
  });

  it("retries only the identical message", () => {
    const first = prepare(test, null);
    if (first.kind !== "ready") throw new Error("fixture must be ready");
    const retry = { ...test, attempts: 1, firstAttemptAt: at(-5 * MINUTE), siteName: first.siteName, payloadFingerprint: first.payloadFingerprint };
    expect(prepare(retry, null)).toEqual(first);
    expect(prepare(retry, null, { testRecipient: "other@example.test" })).toEqual({ kind: "cancel", code: "PAYLOAD_CHANGED" });
  });
});

describe("結果不明的信件重試", () => {
  const { job, subscription } = attempted();
  const without = { sender: { ...runtime.sender, idempotent: false } };

  it("服務商無法排除重複寄送時改為人工核對", () => {
    expect(prepare({ ...job, uncertain: true }, subscription, without)).toEqual({ kind: "cancel", code: "RETRY_UNSAFE" });
  });
  it("服務商能排除重複寄送時以同一封信重試", () => {
    expect(prepare({ ...job, uncertain: true }, subscription)).toMatchObject({ kind: "ready" });
  });
  it("確定未被接受的信件仍可重試", () => {
    expect(prepare(job, subscription, without)).toMatchObject({ kind: "ready" });
  });
});
