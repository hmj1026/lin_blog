import { describe, expect, it } from "vitest";
import {
  NEWSLETTER_CONSENT_NOTICE_VERSION,
  canTransitionSubscriberStatus,
  isSubscriberDeliverable,
  normalizeSubscriberStatus,
  validateOptionalSubscriberName,
  validateSubscriberInput,
} from "@/modules/newsletter/domain";

describe("newsletter domain: validateSubscriberInput()", () => {
  it("accepts Email-only input and normalizes it", () => {
    const result = validateSubscriberInput({ email: " Reader@Example.COM " });

    expect(result).toEqual({ ok: true, value: { email: "reader@example.com" } });
  });

  it("rejects an empty Email", () => {
    const result = validateSubscriberInput({ email: "" });

    expect(result).toEqual({ ok: false, errors: { email: "Email 為必填欄位" } });
  });

  it("rejects a malformed Email", () => {
    const result = validateSubscriberInput({ email: "not-an-email" });

    expect(result.ok).toBe(false);
  });

  it("rejects an Email longer than the supported maximum", () => {
    const result = validateSubscriberInput({ email: `${"a".repeat(250)}@example.com` });

    expect(result.ok).toBe(false);
  });

  it("returns a typed invalid result for non-string runtime input", () => {
    const result = validateSubscriberInput({ email: null as unknown as string });

    expect(result).toEqual({ ok: false, errors: { email: "Email 為必填欄位" } });
  });

  it("returns an immutable normalized value", () => {
    const result = validateSubscriberInput({ email: "reader@example.com" });

    expect(result.ok && Object.isFrozen(result.value)).toBe(true);
  });
});

describe("newsletter domain: optional confirmation name", () => {
  it("normalizes an omitted or blank name to null", () => {
    expect(validateOptionalSubscriberName("   ")).toEqual({ ok: true, value: null });
  });

  it("trims a supplied name", () => {
    expect(validateOptionalSubscriberName("  Reader  ")).toEqual({ ok: true, value: "Reader" });
  });

  it("rejects a supplied name longer than the supported maximum", () => {
    expect(validateOptionalSubscriberName("a".repeat(101)).ok).toBe(false);
  });
});

describe("newsletter domain: lifecycle", () => {
  it("normalizes unknown or missing status filters to CONFIRMED", () => {
    expect(normalizeSubscriberStatus("PENDING")).toBe("PENDING");
    expect(normalizeSubscriberStatus("UNKNOWN")).toBe("CONFIRMED");
    expect(normalizeSubscriberStatus(undefined)).toBe("CONFIRMED");
  });

  it.each([
    ["PENDING", "CONFIRMED"],
    ["CONFIRMED", "UNSUBSCRIBED"],
    ["UNSUBSCRIBED", "PENDING"],
  ] as const)("allows %s → %s", (current, next) => {
    expect(canTransitionSubscriberStatus(current, next)).toBe(true);
  });

  it.each([
    ["PENDING", "UNSUBSCRIBED"],
    ["CONFIRMED", "PENDING"],
    ["UNSUBSCRIBED", "CONFIRMED"],
  ] as const)("rejects stale overwrite %s → %s", (current, next) => {
    expect(canTransitionSubscriberStatus(current, next)).toBe(false);
  });

  it("treats only a currently confirmed subscriber on the current consent version as deliverable", () => {
    expect(
      isSubscriberDeliverable({ status: "CONFIRMED", consentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION })
    ).toBe(true);
  });

  it.each(["PENDING", "UNSUBSCRIBED"] as const)("does not treat %s as deliverable", (status) => {
    expect(isSubscriberDeliverable({ status, consentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION })).toBe(false);
  });

  it("does not treat an outdated consent version as deliverable", () => {
    expect(isSubscriberDeliverable({ status: "CONFIRMED", consentNoticeVersion: "outdated" })).toBe(false);
  });
});
