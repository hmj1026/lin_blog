import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  contactCaptchaVerifier,
  contactNotificationTransport,
  contactRateLimiter,
  isContactCaptchaConfigured,
} from "@/modules/inquiries/infrastructure/config";

describe("合作聯絡環境設定", () => {
  beforeEach(() => {
    vi.stubEnv("EMAIL_PROVIDER", "");
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("CONTACT_FROM_EMAIL", "");
    vi.stubEnv("NEWSLETTER_FROM_EMAIL", "Blog <news@example.test>");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://blog.example.test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([["", "Blog <news@example.test>"], ["Contact <hi@example.test>", "Contact <hi@example.test>"]])(
    "寄件人：另設值 %j 時使用 %s", async (own, expected) => {
      vi.stubEnv("CONTACT_FROM_EMAIL", own);
      const fetchMock = vi.fn().mockResolvedValue({ ok: true });
      vi.stubGlobal("fetch", fetchMock);

      await contactNotificationTransport()!.send({ to: "a@b.test", subject: "s", html: "h", text: "t" }, { idempotencyKey: "k" });

      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ from: expected });
    });

  it.each([
    ["RESEND_API_KEY", ""],
    ["NEWSLETTER_FROM_EMAIL", ""],
    ["NEXT_PUBLIC_SITE_URL", ""],
    ["NEXT_PUBLIC_SITE_URL", "ftp://example.test"],
  ])("%s 為 %j 時視為寄信設定不齊", (key, value) => {
    vi.stubEnv(key, value);

    expect(contactNotificationTransport()).toBeNull();
  });

  it("可改用 Cloudflare 寄送", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "cloudflare");
    expect(contactNotificationTransport()).toBeNull();
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "account");
    vi.stubEnv("CLOUDFLARE_EMAIL_API_TOKEN", "token");
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ result: {} }));
    vi.stubGlobal("fetch", fetchMock);

    await contactNotificationTransport()!.send({ to: "a@b.test", subject: "s", html: "h", text: "t" }, { idempotencyKey: "k" });

    expect(fetchMock.mock.calls[0][0]).toContain("api.cloudflare.com");
  });

  it("人機驗證三項設定缺一即未設定，驗證一律拒絕", async () => {
    vi.stubEnv("RECAPTCHA_SECRET_KEY", "secret");
    vi.stubEnv("NEXT_PUBLIC_RECAPTCHA_SITE_KEY", "site");
    vi.stubEnv("RECAPTCHA_ALLOWED_HOSTNAMES", "");
    vi.stubEnv("NEWSLETTER_CAPTCHA_TEST_DOUBLE", "");

    expect(isContactCaptchaConfigured()).toBe(false);
    expect(await contactCaptchaVerifier().verify("token")).toEqual({ ok: false, reason: "not-configured" });
    vi.stubEnv("RECAPTCHA_ALLOWED_HOSTNAMES", "blog.example.test");
    expect(isContactCaptchaConfigured()).toBe(true);
  });

  it("限流預設每來源 5 次並跨請求共用", async () => {
    const results = [];
    for (let index = 0; index < 6; index++) results.push((await contactRateLimiter().check("203.0.113.5")).allowed);

    expect(results).toEqual([true, true, true, true, true, false]);
  });
});
