import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/newsletter/subscribe/route";
import { newsletterUseCases } from "@/modules/newsletter";

vi.mock("@/modules/newsletter", () => ({
  getNewsletterHostname: vi.fn(() => "localhost"),
  maskNewsletterEmail: vi.fn(() => "masked-email"),
  newsletterUseCases: { subscribe: vi.fn(async () => ({ status: "accepted" })) },
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }));

const subscribe = vi.mocked(newsletterUseCases.subscribe);

function post(extra: object) {
  return POST(new Request("http://localhost/api/newsletter/subscribe", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "reader@example.com", captchaToken: "token", ...extra }),
  }));
}

describe("POST /api/newsletter/subscribe 的訂閱位置", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(["FOOTER", "ARTICLE", "HOME"])("接受固定位置 %s，回應與其他申請相同", async (placement) => {
    const response = await post({ placement });

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ success: true, data: { accepted: true } });
    expect(subscribe).toHaveBeenCalledWith(expect.objectContaining({ placement }));
  });

  it.each(["SIDEBAR", "footer", "", "https://example.test/post", 1, null])("拒絕未知位置 %s", async (placement) => {
    const response = await post({ placement });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ success: false, message: "輸入內容有誤，請確認後再試" });
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("沒有位置的申請照常受理", async () => {
    expect((await post({})).status).toBe(202);
    expect(subscribe.mock.calls[0][0]).not.toHaveProperty("placement");
  });
});
