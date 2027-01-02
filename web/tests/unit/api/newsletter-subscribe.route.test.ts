import { beforeEach, describe, expect, it, vi } from "vitest";
import { after } from "next/server";
import { POST } from "@/app/api/newsletter/subscribe/route";
import { newsletterUseCases } from "@/modules/newsletter";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: vi.fn(),
}));

vi.mock("@/modules/newsletter", () => ({
  getNewsletterHostname: vi.fn(() => "localhost"),
  maskNewsletterEmail: vi.fn(() => "masked-email"),
  newsletterUseCases: { subscribe: vi.fn() },
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

/** 建立 Newsletter subscribe JSON request。 */
function makeRequest(body: unknown, rawBody?: string) {
  return new Request("http://localhost/api/newsletter/subscribe", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: rawBody ?? JSON.stringify(body),
  });
}

const VALID_BODY = { email: "reader@example.com", captchaToken: "token-123" };
const DELIVERY = {
  purpose: "confirmation" as const,
  message: {
    to: "reader@example.com",
    subject: "確認訂閱",
    html: "<p>確認</p>",
    text: "確認",
  },
};

describe("POST /api/newsletter/subscribe", () => {
  beforeEach(() => vi.clearAllMocks());

  it("accepts an Email-only body and never passes a name to the use case", async () => {
    (newsletterUseCases.subscribe as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: "accepted",
    });

    const response = await POST(makeRequest({ ...VALID_BODY, name: "x" }));

    expect(response.status).toBe(202);
    expect(newsletterUseCases.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ email: VALID_BODY.email, captchaToken: VALID_BODY.captchaToken })
    );
    expect(newsletterUseCases.subscribe).not.toHaveBeenCalledWith(expect.objectContaining({ name: expect.anything() }));
    expect(vi.mocked(newsletterUseCases.subscribe).mock.calls[0][0]).not.toHaveProperty("placement");
  });

  it.each([
    [{ ...VALID_BODY, retentionDays: 29 }],
    [{ ...VALID_BODY, retentionDays: 366 }],
    [{ ...VALID_BODY, retentionDays: 180.5 }],
    [{ ...VALID_BODY, retentionDays: "180" }],
    [{ email: 123, captchaToken: "token" }],
    [{ email: "reader@example.com" }],
    [{ email: `${"a".repeat(250)}@a.com`, captchaToken: "token" }],
    [{ email: "reader@example.com", captchaToken: "a".repeat(4097) }],
  ])("returns 400 without invoking the use case for an invalid body", async (body) => {
    const response = await POST(makeRequest(body));

    expect(response.status).toBe(400);
    expect(newsletterUseCases.subscribe).not.toHaveBeenCalled();
  });

  it("returns 400, not 500, for malformed JSON", async () => {
    const response = await POST(makeRequest(undefined, "{not-json"));

    expect(response.status).toBe(400);
    expect(newsletterUseCases.subscribe).not.toHaveBeenCalled();
  });

  it("returns 429 with the exact Retry-After", async () => {
    (newsletterUseCases.subscribe as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: "rate-limited",
      retryAfterSeconds: 42,
    });

    const response = await POST(makeRequest(VALID_BODY));

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("42");
    expect(await response.json()).toEqual({ success: false, message: "請求過於頻繁，請稍後再試" });
  });

  it.each([
    { status: "invalid", errors: { email: "invalid" } },
    { status: "captcha-failed", reason: "invalid-token" },
  ])("maps invalid public requests to the same generic 400 body", async (result) => {
    (newsletterUseCases.subscribe as ReturnType<typeof vi.fn>).mockResolvedValue(result);

    const response = await POST(makeRequest(VALID_BODY));

    expect(response.status).toBe(400);
    expect(response.headers.get("Retry-After")).toBeNull();
    expect(await response.json()).toEqual({ success: false, message: "輸入內容有誤，請確認後再試" });
  });

  it("returns a generic 503 when acquisition is unavailable", async () => {
    (newsletterUseCases.subscribe as ReturnType<typeof vi.fn>).mockResolvedValue({ status: "unavailable" });

    const response = await POST(makeRequest(VALID_BODY));

    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain(VALID_BODY.email);
  });

  it("returns the generic 202 without starting response-lifetime provider work", async () => {
    (newsletterUseCases.subscribe as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: "accepted",
      delivery: DELIVERY,
    });

    const response = await POST(makeRequest(VALID_BODY));

    expect(response.status).toBe(202);
    expect(response.headers.get("Retry-After")).toBeNull();
    expect(await response.json()).toEqual({ success: true, data: { accepted: true } });
    expect(after).not.toHaveBeenCalled();
  });

  it("returns 500 without scheduling delivery when the use case throws", async () => {
    (newsletterUseCases.subscribe as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("database failed"));

    const response = await POST(makeRequest(VALID_BODY));

    expect(response.status).toBe(500);
    expect(response.headers.get("Retry-After")).toBeNull();
    expect(await response.text()).not.toContain("database failed");
    expect(after).not.toHaveBeenCalled();
  });
});
