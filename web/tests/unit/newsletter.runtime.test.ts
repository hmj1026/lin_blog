import { afterEach, describe, expect, it, vi } from "vitest";
import { siteSettingsUseCases } from "@/modules/site-settings";

vi.mock("@/modules/newsletter/infrastructure/prisma/delivery.repository.prisma", () => ({ newsletterDeliveryRepositoryPrisma: { acquireWorker: vi.fn(async () => true), releaseWorker: vi.fn(async () => undefined), startNext: vi.fn() } }));

vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/modules/site-settings", () => ({
  siteSettingsUseCases: {
    getDefault: vi.fn(async () => ({ showNewsletter: false })),
    getNewsletterSettings: vi.fn(async () => ({ showNewsletter: false, newsletterEmailEnabled: false, newsletterRetentionDays: 180, newsletterDailyLimit: 80, newsletterMonthlyLimit: 2400, newsletterBackfillDailyLimit: 60 })),
  },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("Newsletter runtime isolation", () => {
  it("shares the lazily initialized limiter across acquisition requests", async () => {
    vi.stubEnv("NEWSLETTER_RATE_LIMIT_MAX", "1");
    vi.stubEnv("NEWSLETTER_RATE_LIMIT_WINDOW_SECONDS", "600");
    vi.stubEnv("APP_REPLICA_COUNT", "1");
    vi.stubEnv("NEWSLETTER_CAPTCHA_TEST_DOUBLE", "1");
    const { newsletterUseCases } = await import("@/modules/newsletter");
    const input = { email: "controlled@example.test", captchaToken: "e2e-expired", sourceKey: "same-source" };
    expect(await newsletterUseCases.subscribe(input)).toMatchObject({ status: "captcha-failed" });
    expect(await newsletterUseCases.subscribe(input)).toMatchObject({ status: "rate-limited" });
  });
  it("keeps global configuration available when optional email settings are malformed", async () => {
    vi.stubEnv("NEWSLETTER_REPLY_TO_EMAIL", "invalid");
    vi.stubEnv("NEWSLETTER_PRIVACY_EMAIL", "invalid");
    vi.stubEnv("NEWSLETTER_TOKEN_SECRET", "short");
    await expect(import("@/env")).resolves.toHaveProperty("env");
  });
  it("does not start a provider call after the email switch is disabled", async () => {
    vi.mocked(siteSettingsUseCases.getNewsletterSettings).mockResolvedValue({ showNewsletter: true, newsletterEmailEnabled: false, newsletterRetentionDays: 180, newsletterDailyLimit: 80, newsletterMonthlyLimit: 2400, newsletterBackfillDailyLimit: 60 });
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("NEWSLETTER_FROM_EMAIL", "newsletter@news.example.com");
    vi.stubEnv("NEWSLETTER_REPLY_TO_EMAIL", "reply@example.com");
    vi.stubEnv("NEWSLETTER_PRIVACY_EMAIL", "privacy@example.com");
    vi.stubEnv("NEWSLETTER_TOKEN_SECRET", "a-test-secret-with-more-than-32-characters");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.com");
    const provider = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal("fetch", provider);
    const newsletter = await import("@/modules/newsletter");
    await newsletter.newsletterDeliveryUseCases.run();
    expect(provider).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
  it.each([false, true])("offers deferred collection without any email configuration (email enabled: %s)", async (enabled) => {
    vi.mocked(siteSettingsUseCases.getNewsletterSettings).mockResolvedValue({ showNewsletter: true, newsletterEmailEnabled: enabled, newsletterRetentionDays: 180, newsletterDailyLimit: 80, newsletterMonthlyLimit: 2400, newsletterBackfillDailyLimit: 60 });
    vi.mocked(siteSettingsUseCases.getDefault).mockResolvedValue({ showNewsletter: true } as never);
    for (const key of ["RESEND_API_KEY", "NEWSLETTER_FROM_EMAIL", "NEWSLETTER_REPLY_TO_EMAIL", "NEWSLETTER_PRIVACY_EMAIL", "NEWSLETTER_TOKEN_SECRET"]) vi.stubEnv(key, "");
    vi.stubEnv("RECAPTCHA_SECRET_KEY", "test-secret");
    vi.stubEnv("NEXT_PUBLIC_RECAPTCHA_SITE_KEY", "test-site");
    vi.stubEnv("RECAPTCHA_ALLOWED_HOSTNAMES", "example.com");
    const newsletter = await import("@/modules/newsletter");
    await expect(newsletter.getNewsletterAcquisitionState()).resolves.toEqual({ state: "deferred", retentionDays: 180 });
  });

  it("keeps a disabled public placement usable with an invalid acquisition limiter", async () => {
    vi.mocked(siteSettingsUseCases.getNewsletterSettings).mockResolvedValue({ showNewsletter: false, newsletterEmailEnabled: false, newsletterRetentionDays: 180, newsletterDailyLimit: 80, newsletterMonthlyLimit: 2400, newsletterBackfillDailyLimit: 60 });
    vi.mocked(siteSettingsUseCases.getDefault).mockResolvedValue({ showNewsletter: false } as never);
    vi.stubEnv("NEWSLETTER_RATE_LIMIT_MAX", "invalid");
    const newsletter = await import("@/modules/newsletter");
    await expect(newsletter.getNewsletterAcquisitionState()).resolves.toEqual({ state: "hidden", retentionDays: 180 });
  });
});
