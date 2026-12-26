import { describe, expect, it, vi } from "vitest";
import { createRecaptchaVerifier } from "@/lib/captcha/recaptcha";
import { createInMemoryRateLimiter } from "@/lib/rate-limit/in-memory-rate-limiter";
import { createResendSender } from "@/lib/email/resend";

const message = { to: "owner@example.test", subject: "主旨", html: "<p>內容</p>", text: "內容" };

describe("共用人機驗證", () => {
  it("連線失敗以呼叫端指定的事件名稱記錄，不含 token", async () => {
    const warn = vi.fn();
    const verifier = createRecaptchaVerifier(
      { secretKey: "secret", allowedHostnames: ["example.test"] },
      { fetchImpl: vi.fn().mockRejectedValue(new TypeError("boom")), warn, failureEvent: "contact.captcha.request_failed" },
    );

    expect(await verifier.verify("token-value")).toEqual({ ok: false, reason: "provider-error" });
    expect(warn).toHaveBeenCalledWith("contact.captcha.request_failed", { error: "TypeError" });
  });
});

describe("共用限流", () => {
  const base = { windowSeconds: 60, maxRequests: 1, routeKey: "/api/contact", envPrefix: "CONTACT", name: "ContactRateLimiter" };

  it("每個限流器各自計數，超過額度回傳等待秒數", async () => {
    const first = createInMemoryRateLimiter(base, { now: () => 0 });
    const second = createInMemoryRateLimiter({ ...base, routeKey: "/api/other" }, { now: () => 0 });

    expect(await first.check("203.0.113.1")).toEqual({ allowed: true });
    expect(await first.check("203.0.113.1")).toEqual({ allowed: false, retryAfterSeconds: 60 });
    expect(await second.check("203.0.113.1")).toEqual({ allowed: true });
  });

  it("儲存的鍵不含原始來源", async () => {
    const store = new Map<string, number[]>();
    await createInMemoryRateLimiter(base, { store }).check("203.0.113.1");

    expect([...store.keys()][0]).toMatch(/^\/api\/contact:[0-9a-f]{64}$/);
  });

  it("設定錯誤與多實例時指出是哪個限流器", () => {
    expect(() => createInMemoryRateLimiter({ ...base, maxRequests: 0 })).toThrow("CONTACT_RATE_LIMIT_MAX");
    expect(() => createInMemoryRateLimiter({ ...base, replicaCount: 2 })).toThrow("ContactRateLimiter is process-local");
  });
});

describe("共用寄信傳輸", () => {
  const config = { apiKey: "re_test", from: "Blog <no-reply@example.test>" };

  it("帶入寄件資料與冪等鍵；沒有回信地址時不送出 reply_to", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true });

    expect(await createResendSender(config, config, { fetch: fetchImpl }).send(message, { idempotencyKey: "key-1" })).toEqual({ status: "sent" });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers["Idempotency-Key"]).toBe("key-1");
    expect(JSON.parse(init.body)).not.toHaveProperty("reply_to");
  });

  it("失敗以指定事件記錄固定代碼，不含收件人", async () => {
    const warn = vi.fn();
    const result = await createResendSender(config, config, {
      fetch: vi.fn().mockResolvedValue({ ok: false, status: 500 }), warn, failureEvent: "contact.email.provider_failure",
    }).send(message, { idempotencyKey: "key-1" });

    expect(result).toEqual({ status: "unknown", code: "PROVIDER_ERROR" });
    expect(warn).toHaveBeenCalledWith("contact.email.provider_failure", { code: "HTTP_ERROR", status: 500 });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("owner@example.test");
  });
});
