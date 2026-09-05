import { describe, expect, it } from "vitest";
import { resolveNewsletterRuntimeConfig } from "@/modules/newsletter/infrastructure/email/config";

const COMPLETE_CONFIG = {
  enabled: true,
  resendApiKey: "re_test_key",
  from: "Lin Blog <newsletter@news.example.com>",
  replyTo: "reply@example.com",
  privacyEmail: "privacy@example.com",
  siteUrl: "https://example.com",
  tokenSecret: "token-secret-with-at-least-32-characters",
} as const;

describe("resolveNewsletterRuntimeConfig", () => {
  it.each([
    { replyTo: "invalid" }, { privacyEmail: "invalid" }, { from: "invalid" }, { siteUrl: "javascript:alert(1)" },
  ])("keeps malformed optional transport settings unavailable", (override) => {
    expect(resolveNewsletterRuntimeConfig({ ...COMPLETE_CONFIG, ...override }).available).toBe(false);
  });
  it("reports disabled without requiring provider settings when acquisition is off", () => {
    expect(resolveNewsletterRuntimeConfig({ enabled: false })).toEqual({ available: false, reason: "disabled" });
  });

  it.each([
    "resendApiKey",
    "from",
    "replyTo",
    "privacyEmail",
    "siteUrl",
    "tokenSecret",
  ] as const)("fails closed when %s is missing", (missing) => {
    const input = { ...COMPLETE_CONFIG, [missing]: undefined };

    expect(resolveNewsletterRuntimeConfig(input)).toEqual({
      available: false,
      reason: "incomplete-configuration",
    });
  });

  it("returns the complete server-only Resend configuration", () => {
    expect(resolveNewsletterRuntimeConfig(COMPLETE_CONFIG)).toEqual({
      available: true,
      config: {
        provider: "resend",
        siteUrl: "https://example.com",
        tokenSecret: "token-secret-with-at-least-32-characters",
        privacyEmail: "privacy@example.com",
        resend: {
          apiKey: "re_test_key",
          from: "Lin Blog <newsletter@news.example.com>",
          replyTo: "reply@example.com",
        },
      },
    });
  });

  it("fails closed when the token secret is shorter than 32 characters", () => {
    expect(resolveNewsletterRuntimeConfig({ ...COMPLETE_CONFIG, tokenSecret: "too-short" })).toEqual({
      available: false,
      reason: "incomplete-configuration",
    });
  });

  it("cannot switch production composition to a fake provider", () => {
    const result = resolveNewsletterRuntimeConfig({
      ...COMPLETE_CONFIG,
      ...({ sender: "fake", nodeEnv: "production" } as Record<string, string>),
    });

    expect(result.available && result.config.provider).toBe("resend");
  });
});
