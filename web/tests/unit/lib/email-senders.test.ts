import { afterEach, describe, expect, it, vi } from "vitest";
import { createCloudflareSender } from "@/lib/email/cloudflare";
import { EMAIL_TIMEOUT_MS } from "@/lib/email/http";
import { createEmailSender, emailProviderLabel, resolveEmailTransport } from "@/lib/email/provider";
import { createResendSender } from "@/lib/email/resend";

const CONFIG = { apiKey: "re_secret_key" };
const IDENTITY = { from: "Lin Blog <newsletter@news.example.com>", replyTo: "reply@example.com" };
const MESSAGE = {
  to: "reader@example.com",
  subject: "確認訂閱",
  html: "<p>確認</p>",
  text: "確認",
};

function response(ok: boolean, status: number): Response {
  return { ok, status } as Response;
}

afterEach(() => vi.restoreAllMocks());

describe("Resend 寄信", () => {
  it("respects an HTTP-date Retry-After without exposing provider content", async () => {
    const sender = createResendSender(CONFIG, IDENTITY, {
      now: () => new Date("2026-09-05T12:00:00Z"),
      fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response("private provider body", { status: 429, headers: { "Retry-After": "Sat, 05 Sep 2026 12:10:00 GMT" } })),
    });
    expect(await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" })).toEqual({ status: "failed", code: "RATE_LIMITED", retryAfterSeconds: 600 });
  });

  it.each([401, 403])("classifies credential or unverified sender-domain rejection %s as a pause", async (status) => {
    const sender = createResendSender(CONFIG, IDENTITY, { fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response("unverified private sender domain", { status })) });
    expect(await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" })).toEqual({ status: "failed", code: "AUTHENTICATION" });
  });

  it("uses a stable idempotency header and classifies transport interruption as unknown", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error("timeout"));
    const sender = createResendSender(CONFIG, IDENTITY, { fetch });
    expect(await sender.send(MESSAGE, { idempotencyKey: "newsletter/stable-id" })).toEqual({ status: "unknown", code: "TRANSPORT_ERROR" });
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ headers: expect.objectContaining({ "Idempotency-Key": "newsletter/stable-id" }) }));
  });
  it("sends the native REST payload with configured From and Reply-To", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(true, 200));
    const sender = createResendSender(CONFIG, IDENTITY, { fetch });

    await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" });

    expect(fetch).toHaveBeenCalledWith(
      "https://api.resend.com/emails",
      expect.objectContaining({
        method: "POST",
        headers: { Authorization: "Bearer re_secret_key", "Content-Type": "application/json", "Idempotency-Key": "newsletter/test-id" },
        body: JSON.stringify({
          from: IDENTITY.from,
          to: [MESSAGE.to],
          reply_to: IDENTITY.replyTo,
          subject: MESSAGE.subject,
          html: MESSAGE.html,
          text: MESSAGE.text,
        }),
      })
    );
  });

  it("uses the default abort timeout", async () => {
    const signal = new AbortController().signal;
    const timeoutSignal = vi.fn(() => signal);
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(true, 200));
    const sender = createResendSender(CONFIG, IDENTITY, { fetch, timeoutSignal });

    await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" });

    expect(timeoutSignal).toHaveBeenCalledWith(EMAIL_TIMEOUT_MS);
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ signal }));
  });

  it("maps a successful response to a fixed result without provider payload", async () => {
    const sender = createResendSender(CONFIG, IDENTITY, {
      fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(true, 200)),
    });

    expect(await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" })).toEqual({ status: "sent" });
  });

  it("maps non-2xx to failed and logs only a fixed code and status", async () => {
    const warn = vi.fn();
    const sender = createResendSender(CONFIG, IDENTITY, {
      fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(false, 422)),
      warn,
    });

    expect(await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" })).toEqual({ status: "failed", code: "INVALID_REQUEST" });
    expect(warn).toHaveBeenCalledWith("email.provider_failure", {
      code: "HTTP_ERROR",
      status: 422,
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(MESSAGE.to);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(CONFIG.apiKey);
  });

  it("maps network failure to unknown without exposing the exception", async () => {
    const warn = vi.fn();
    const sender = createResendSender(CONFIG, IDENTITY, {
      fetch: vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error("provider-payload-secret")),
      warn,
    });

    expect(await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" })).toEqual({ status: "unknown", code: "TRANSPORT_ERROR" });
    expect(warn).toHaveBeenCalledWith("email.provider_failure", { code: "NETWORK_ERROR" });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("provider-payload-secret");
  });
});

describe("Cloudflare 寄信", () => {
  const CLOUDFLARE = { accountId: "account-id", apiToken: "cf_secret_token" };
  const accepted = (result: object) => Response.json({ success: true, result });
  const reply = (fetched: Response, warn = vi.fn()) => ({
    warn,
    sender: createCloudflareSender(CLOUDFLARE, IDENTITY, { fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(fetched), warn }),
  });
  const send = (sender: ReturnType<typeof createCloudflareSender>) => sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" });

  it.each([
    ["Lin Blog <news@example.com>", { address: "news@example.com", name: "Lin Blog" }],
    ['"Lin, Blog" <news@example.com>', { address: "news@example.com", name: "Lin, Blog" }],
    ["<news@example.com>", { address: "news@example.com" }],
    ["news@example.com", "news@example.com"],
  ])("寄件人 %s 拆成地址與顯示名稱", async (from, expected) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(accepted({ delivered: [MESSAGE.to] }));
    expect(await send(createCloudflareSender(CLOUDFLARE, { from, replyTo: "reply@example.com" }, { fetch }))).toEqual({ status: "sent" });

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://api.cloudflare.com/client/v4/accounts/account-id/email/sending/send");
    expect(init?.headers).toEqual({ Authorization: "Bearer cf_secret_token", "Content-Type": "application/json" });
    expect(JSON.parse(init?.body as string)).toEqual({
      from: expected, to: MESSAGE.to, reply_to: "reply@example.com", subject: MESSAGE.subject, html: MESSAGE.html, text: MESSAGE.text,
    });
  });

  it.each([
    ["排入佇列", { delivered: [], queued: [MESSAGE.to] }, { status: "sent" }],
    ["被退信", { permanent_bounces: [MESSAGE.to] }, { status: "failed", code: "INVALID_REQUEST" }],
    ["列入停寄名單", { suppressed_recipients: [MESSAGE.to] }, { status: "failed", code: "INVALID_REQUEST" }],
  ])("HTTP 200 且收件人%s", async (_name, result, expected) => {
    expect(await send(reply(accepted(result)).sender)).toEqual(expected);
  });

  it("HTTP 200 但回應無法解析時仍視為已接受，避免重複寄送", async () => {
    expect(await send(reply(new Response("not json", { status: 200 })).sender)).toEqual({ status: "sent" });
  });

  it.each([
    [403, { status: "failed", code: "AUTHENTICATION" }],
    [400, { status: "failed", code: "INVALID_REQUEST" }],
    [429, { status: "failed", code: "RATE_LIMITED", retryAfterSeconds: 60 }],
    [503, { status: "unknown", code: "PROVIDER_ERROR" }],
  ])("HTTP %s 轉成固定結果，日誌只留數字代碼", async (status, expected) => {
    const { sender, warn } = reply(Response.json({ errors: [{ code: 10208, message: `rejected ${MESSAGE.to}` }] }, { status }));
    expect(await send(sender)).toEqual(expected);
    expect(warn.mock.calls).toEqual([["email.provider_failure", { code: "HTTP_ERROR", status, providerCode: 10208 }]]);
  });
});

describe("選擇寄信服務", () => {
  it.each([
    [{ resendApiKey: " key " }, { config: { provider: "resend", apiKey: "key" }, missingKeys: [] }],
    [{ provider: "resend" }, { config: null, missingKeys: ["RESEND_API_KEY"] }],
    [{ provider: "cloudflare", cloudflareAccountId: "id", cloudflareApiToken: "token" }, { config: { provider: "cloudflare", accountId: "id", apiToken: "token" }, missingKeys: [] }],
    [{ provider: "cloudflare", resendApiKey: "key" }, { config: null, missingKeys: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_EMAIL_API_TOKEN"] }],
    [{ provider: "other", resendApiKey: "key" }, { config: null, missingKeys: ["EMAIL_PROVIDER"] }],
  ])("%j", (input, expected) => {
    expect(resolveEmailTransport(input)).toEqual(expected);
  });

  it("只有 Resend 能排除重複寄送", () => {
    expect(createEmailSender({ provider: "resend", apiKey: "k" }, IDENTITY).idempotent).toBe(true);
    expect(createEmailSender({ provider: "cloudflare", accountId: "a", apiToken: "t" }, IDENTITY).idempotent).toBe(false);
  });

  it("揭露名稱與所選服務一致", () => {
    expect(emailProviderLabel({})).toBe("Resend");
    expect(emailProviderLabel({ provider: "cloudflare" })).toBe("Cloudflare Email Service");
  });
});
