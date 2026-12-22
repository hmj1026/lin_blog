import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RESEND_SEND_TIMEOUT_MS,
  createResendTransactionalEmailSender,
} from "@/modules/newsletter/infrastructure/email/resend.adapter";

const CONFIG = {
  apiKey: "re_secret_key",
  from: "Lin Blog <newsletter@news.example.com>",
  replyTo: "reply@example.com",
};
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

describe("Resend transactional Email adapter", () => {
  it("respects an HTTP-date Retry-After without exposing provider content", async () => {
    const sender = createResendTransactionalEmailSender(CONFIG, {
      now: () => new Date("2026-09-05T12:00:00Z"),
      fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response("private provider body", { status: 429, headers: { "Retry-After": "Sat, 05 Sep 2026 12:10:00 GMT" } })),
    });
    expect(await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" })).toEqual({ status: "failed", code: "RATE_LIMITED", retryAfterSeconds: 600 });
  });

  it.each([401, 403])("classifies credential or unverified sender-domain rejection %s as a pause", async (status) => {
    const sender = createResendTransactionalEmailSender(CONFIG, { fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response("unverified private sender domain", { status })) });
    expect(await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" })).toEqual({ status: "failed", code: "AUTHENTICATION" });
  });

  it("uses a stable idempotency header and classifies transport interruption as unknown", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error("timeout"));
    const sender = createResendTransactionalEmailSender(CONFIG, { fetch });
    expect(await sender.send(MESSAGE, { idempotencyKey: "newsletter/stable-id" })).toEqual({ status: "unknown", code: "TRANSPORT_ERROR" });
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ headers: expect.objectContaining({ "Idempotency-Key": "newsletter/stable-id" }) }));
  });
  it("sends the native REST payload with configured From and Reply-To", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(true, 200));
    const sender = createResendTransactionalEmailSender(CONFIG, { fetch });

    await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" });

    expect(fetch).toHaveBeenCalledWith(
      "https://api.resend.com/emails",
      expect.objectContaining({
        method: "POST",
        headers: { Authorization: "Bearer re_secret_key", "Content-Type": "application/json", "Idempotency-Key": "newsletter/test-id" },
        body: JSON.stringify({
          from: CONFIG.from,
          to: [MESSAGE.to],
          reply_to: CONFIG.replyTo,
          subject: MESSAGE.subject,
          html: MESSAGE.html,
          text: MESSAGE.text,
        }),
      })
    );
  });

  it("uses a five-second abort timeout", async () => {
    const signal = new AbortController().signal;
    const timeoutSignal = vi.fn(() => signal);
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(true, 200));
    const sender = createResendTransactionalEmailSender(CONFIG, { fetch, timeoutSignal });

    await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" });

    expect(timeoutSignal).toHaveBeenCalledWith(RESEND_SEND_TIMEOUT_MS);
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ signal }));
  });

  it("maps a successful response to a fixed result without provider payload", async () => {
    const sender = createResendTransactionalEmailSender(CONFIG, {
      fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(true, 200)),
    });

    expect(await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" })).toEqual({ status: "sent" });
  });

  it("maps non-2xx to failed and logs only a fixed code and status", async () => {
    const warn = vi.fn();
    const sender = createResendTransactionalEmailSender(CONFIG, {
      fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(false, 422)),
      warn,
    });

    expect(await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" })).toEqual({ status: "failed", code: "INVALID_REQUEST" });
    expect(warn).toHaveBeenCalledWith("newsletter.email.provider_failure", {
      code: "HTTP_ERROR",
      status: 422,
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(MESSAGE.to);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(CONFIG.apiKey);
  });

  it("maps network failure to unknown without exposing the exception", async () => {
    const warn = vi.fn();
    const sender = createResendTransactionalEmailSender(CONFIG, {
      fetch: vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error("provider-payload-secret")),
      warn,
    });

    expect(await sender.send(MESSAGE, { idempotencyKey: "newsletter/test-id" })).toEqual({ status: "unknown", code: "TRANSPORT_ERROR" });
    expect(warn).toHaveBeenCalledWith("newsletter.email.provider_failure", { code: "NETWORK_ERROR" });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("provider-payload-secret");
  });
});
