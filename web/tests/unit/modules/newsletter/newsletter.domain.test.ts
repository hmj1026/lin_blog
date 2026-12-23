import { describe, expect, it } from "vitest";
import {
  NEWSLETTER_CONSENT_NOTICE_VERSION,
  canTransitionNewsletterSubscriptionStatus,
  isDeliverableSubscriber,
  normalizeNewsletterSubscriptionStatus,
  validateOptionalNewsletterSubscriptionName,
  validateNewsletterSubscriptionInput,
} from "@/modules/newsletter/domain";

describe("訂閱申請驗證 validateNewsletterSubscriptionInput()", () => {
  it("accepts Email-only input and normalizes it", () => {
    const result = validateNewsletterSubscriptionInput({ email: " Reader@Example.COM " });

    expect(result).toEqual({ ok: true, value: { email: "reader@example.com" } });
  });

  it("rejects an empty Email", () => {
    const result = validateNewsletterSubscriptionInput({ email: "" });

    expect(result).toEqual({ ok: false, errors: { email: "Email 為必填欄位" } });
  });

  it("rejects a malformed Email", () => {
    const result = validateNewsletterSubscriptionInput({ email: "not-an-email" });

    expect(result.ok).toBe(false);
  });

  it("rejects an Email longer than the supported maximum", () => {
    const result = validateNewsletterSubscriptionInput({ email: `${"a".repeat(250)}@example.com` });

    expect(result.ok).toBe(false);
  });

  it("returns a typed invalid result for non-string runtime input", () => {
    const result = validateNewsletterSubscriptionInput({ email: null as unknown as string });

    expect(result).toEqual({ ok: false, errors: { email: "Email 為必填欄位" } });
  });

  it("returns an immutable normalized value", () => {
    const result = validateNewsletterSubscriptionInput({ email: "reader@example.com" });

    expect(result.ok && Object.isFrozen(result.value)).toBe(true);
  });
});

describe("newsletter domain: optional confirmation name", () => {
  it("normalizes an omitted or blank name to null", () => {
    expect(validateOptionalNewsletterSubscriptionName("   ")).toEqual({ ok: true, value: null });
  });

  it("trims a supplied name", () => {
    expect(validateOptionalNewsletterSubscriptionName("  Reader  ")).toEqual({ ok: true, value: "Reader" });
  });

  it("rejects a supplied name longer than the supported maximum", () => {
    expect(validateOptionalNewsletterSubscriptionName("a".repeat(101)).ok).toBe(false);
  });
});

describe("newsletter domain: lifecycle", () => {
  it("normalizes unknown or missing status filters to CONFIRMED", () => {
    expect(normalizeNewsletterSubscriptionStatus("PENDING")).toBe("PENDING");
    expect(normalizeNewsletterSubscriptionStatus("UNKNOWN")).toBe("CONFIRMED");
    expect(normalizeNewsletterSubscriptionStatus(undefined)).toBe("CONFIRMED");
  });

  it.each([
    ["PENDING", "CONFIRMED"],
    ["CONFIRMED", "UNSUBSCRIBED"],
    ["UNSUBSCRIBED", "PENDING"],
  ] as const)("allows %s → %s", (current, next) => {
    expect(canTransitionNewsletterSubscriptionStatus(current, next)).toBe(true);
  });

  it.each([
    ["PENDING", "UNSUBSCRIBED"],
    ["CONFIRMED", "PENDING"],
    ["UNSUBSCRIBED", "CONFIRMED"],
  ] as const)("rejects stale overwrite %s → %s", (current, next) => {
    expect(canTransitionNewsletterSubscriptionStatus(current, next)).toBe(false);
  });

  it("只有已確認且同意版本有效的訂閱關係才可寄送", () => {
    expect(
      isDeliverableSubscriber({ status: "CONFIRMED", consentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION })
    ).toBe(true);
  });

  it.each(["PENDING", "UNSUBSCRIBED"] as const)("does not treat %s as deliverable", (status) => {
    expect(isDeliverableSubscriber({ status, consentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION })).toBe(false);
  });

  it("does not treat an outdated consent version as deliverable", () => {
    expect(isDeliverableSubscriber({ status: "CONFIRMED", consentNoticeVersion: "outdated" })).toBe(false);
  });
});
