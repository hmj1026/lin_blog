import { inspectNewsletterConfiguration } from "@/modules/newsletter/infrastructure/email/config";
import { describe, expect, it } from "vitest";
import { resolveNewsletterRuntimeConfig } from "@/modules/newsletter/infrastructure/email/config";

const COMPLETE_CONFIG = {
  enabled: true,
  transport: { resendApiKey: "re_test_key" },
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
    "transport",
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
        siteUrl: "https://example.com",
        tokenSecret: "token-secret-with-at-least-32-characters",
        privacyEmail: "privacy@example.com",
        transport: { provider: "resend", apiKey: "re_test_key" },
        from: "Lin Blog <newsletter@news.example.com>",
        replyTo: "reply@example.com",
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

    expect(result.available && result.config.transport.provider).toBe("resend");
  });
});

it("reports only missing or invalid KEY names including the fixed test recipient", () => {
  const status = inspectNewsletterConfiguration({ enabled: true, transport: { resendApiKey: "private-key" }, from: "sender@example.test", replyTo: "reply@example.test", privacyEmail: "privacy@example.test", siteUrl: "https://example.test", tokenSecret: "secret-too-short", testRecipient: "invalid-private-value" });
  expect(status).toEqual({ missingKeys: ["NEWSLETTER_TOKEN_SECRET", "NEWSLETTER_TEST_EMAIL"], testRecipient: null });
  expect(JSON.stringify(status)).not.toContain("private-key");
});
