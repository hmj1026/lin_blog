import { beforeEach, describe, expect, it, vi } from "vitest";
import { after } from "next/server";
import { newsletterUseCases, sendNewsletterDelivery } from "@/modules/newsletter";
import { logger } from "@/lib/logger";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: vi.fn(),
}));

vi.mock("@/modules/newsletter", () => ({
  getNewsletterClientSource: vi.fn(() => "source-key"),
  getNewsletterHostname: vi.fn(() => "localhost"),
  maskNewsletterEmail: vi.fn(() => "masked-email"),
  newsletterUseCases: {
    confirm: vi.fn(),
    requestManagement: vi.fn(),
    unsubscribe: vi.fn(),
  },
  sendNewsletterDelivery: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

/** 建立指定公開 Newsletter endpoint 的 JSON POST。 */
function request(path: string, body: unknown, rawBody?: string) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost" },
    body: rawBody ?? JSON.stringify(body),
  });
}

/** 將公開 Newsletter 路由產生的結構化日誌序列化，供敏感資料洩漏斷言使用。 */
function serializedLogs() {
  return JSON.stringify([
    ...(logger.error as ReturnType<typeof vi.fn>).mock.calls,
    ...(logger.warn as ReturnType<typeof vi.fn>).mock.calls,
    ...(logger.info as ReturnType<typeof vi.fn>).mock.calls,
  ]);
}

describe("POST /api/newsletter/confirm", () => {
  beforeEach(() => vi.clearAllMocks());

  it("passes only the POST body token and optional name to confirmation", async () => {
    const { POST } = await import("@/app/api/newsletter/confirm/route");
    (newsletterUseCases.confirm as ReturnType<typeof vi.fn>).mockResolvedValue({ status: "confirmed" });

    const response = await POST(request("/api/newsletter/confirm", { token: "token", name: "  讀者  " }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { confirmed: true } });
    expect(newsletterUseCases.confirm).toHaveBeenCalledWith({ token: "token", name: "  讀者  " });
  });

  it("never records the confirmation token or optional name in logs", async () => {
    const { POST } = await import("@/app/api/newsletter/confirm/route");
    (newsletterUseCases.confirm as ReturnType<typeof vi.fn>).mockResolvedValue({ status: "confirmed" });

    await POST(
      request("/api/newsletter/confirm", {
        token: "confirmation-secret-token",
        name: "敏感姓名",
      })
    );

    expect(logger.info).toHaveBeenCalled();
    expect(serializedLogs()).not.toContain("confirmation-secret-token");
    expect(serializedLogs()).not.toContain("敏感姓名");
  });

  it.each([
    [{}, 400],
    [{ token: "" }, 400],
    [{ token: "token", name: "x".repeat(101) }, 400],
  ])("rejects malformed confirmation input without mutation", async (body, status) => {
    const { POST } = await import("@/app/api/newsletter/confirm/route");
    const response = await POST(request("/api/newsletter/confirm", body));

    expect(response.status).toBe(status);
    expect(newsletterUseCases.confirm).not.toHaveBeenCalled();
  });

  it("returns the same generic 400 for invalid or expired credentials", async () => {
    const { POST } = await import("@/app/api/newsletter/confirm/route");
    (newsletterUseCases.confirm as ReturnType<typeof vi.fn>).mockResolvedValue({ status: "invalid-or-expired" });

    const response = await POST(request("/api/newsletter/confirm", { token: "stale" }));

    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain("stale");
  });

  it("does not expose a GET mutation handler", async () => {
    const route = await import("@/app/api/newsletter/confirm/route");
    expect("GET" in route).toBe(false);
  });
});

describe("POST /api/newsletter/manage-request", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns generic 202 and schedules an available management delivery after response", async () => {
    const { POST } = await import("@/app/api/newsletter/manage-request/route");
    const delivery = {
      purpose: "management",
      message: { to: "reader@example.com", subject: "管理", html: "管理", text: "管理" },
    };
    (newsletterUseCases.requestManagement as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: "accepted",
      delivery,
    });

    const response = await POST(
      request("/api/newsletter/manage-request", {
        email: "reader@example.com",
        captchaToken: "captcha",
      })
    );

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ success: true, data: { accepted: true } });
    expect(sendNewsletterDelivery).not.toHaveBeenCalled();
    const scheduled = (after as ReturnType<typeof vi.fn>).mock.calls[0][0] as () => Promise<void>;
    await scheduled();
    expect(sendNewsletterDelivery).toHaveBeenCalledWith(delivery);
  });

  it("returns the byte-identical 202 without scheduling when no Email state is eligible", async () => {
    const { POST } = await import("@/app/api/newsletter/manage-request/route");
    (newsletterUseCases.requestManagement as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: "accepted",
      delivery: null,
    });

    const response = await POST(
      request("/api/newsletter/manage-request", {
        email: "unknown@example.com",
        captchaToken: "captcha",
      })
    );

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ success: true, data: { accepted: true } });
    expect(after).not.toHaveBeenCalled();
  });

  it.each([
    [{ status: "invalid", errors: { email: "invalid" } }, 400],
    [{ status: "captcha-failed", reason: "invalid-token" }, 400],
    [{ status: "rate-limited", retryAfterSeconds: 15 }, 429],
    [{ status: "unavailable" }, 503],
  ])("maps management request outcomes without enumeration", async (result, status) => {
    const { POST } = await import("@/app/api/newsletter/manage-request/route");
    (newsletterUseCases.requestManagement as ReturnType<typeof vi.fn>).mockResolvedValue(result);

    const response = await POST(
      request("/api/newsletter/manage-request", {
        email: "reader@example.com",
        captchaToken: "captcha",
      })
    );

    expect(response.status).toBe(status);
    expect(await response.text()).not.toContain("reader@example.com");
  });
});

describe("POST /api/newsletter/unsubscribe", () => {
  beforeEach(() => vi.clearAllMocks());

  it("performs explicit unsubscribe and keeps a valid replay successful", async () => {
    const { POST } = await import("@/app/api/newsletter/unsubscribe/route");
    (newsletterUseCases.unsubscribe as ReturnType<typeof vi.fn>).mockResolvedValue({ status: "unsubscribed" });

    const first = await POST(request("/api/newsletter/unsubscribe", { token: "management-token" }));
    const replay = await POST(request("/api/newsletter/unsubscribe", { token: "management-token" }));

    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(await first.json()).toEqual({ success: true, data: { unsubscribed: true } });
  });

  it("returns a generic 400 for missing, expired, or stale tokens", async () => {
    const { POST } = await import("@/app/api/newsletter/unsubscribe/route");
    (newsletterUseCases.unsubscribe as ReturnType<typeof vi.fn>).mockResolvedValue({ status: "invalid-or-expired" });

    const response = await POST(request("/api/newsletter/unsubscribe", { token: "stale-secret" }));

    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain("stale-secret");
  });

  it("never records a rejected management token in logs", async () => {
    const { POST } = await import("@/app/api/newsletter/unsubscribe/route");
    (newsletterUseCases.unsubscribe as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: "invalid-or-expired",
    });

    await POST(request("/api/newsletter/unsubscribe", { token: "rejected-management-secret" }));

    expect(logger.warn).toHaveBeenCalled();
    expect(serializedLogs()).not.toContain("rejected-management-secret");
  });

  it("does not expose a GET mutation handler", async () => {
    const route = await import("@/app/api/newsletter/unsubscribe/route");
    expect("GET" in route).toBe(false);
  });
});
