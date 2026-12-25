import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { config, proxy } from "@/proxy";

const db = vi.hoisted(() => ({ page: vi.fn(), settings: vi.fn() }));
vi.mock("@/env.auth", () => ({ authEnv: { NEXTAUTH_SECRET: "test" } }));
vi.mock("@/lib/db", () => ({ prisma: { sitePage: { findUnique: db.page }, siteSetting: { findUnique: db.settings } } }));
vi.mock("@/modules/posts", () => ({ loadSlugRedirectSources: vi.fn(), toRedirectLookup: () => null }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const open = (path: string) => proxy(new NextRequest(`http://localhost${path}`));

describe("/collaboration 轉址", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.page.mockResolvedValue({ published: false, title: "草稿標題", content: "草稿內容" });
    db.settings.mockResolvedValue({ showContact: true });
  });

  it("未發布且聯絡頁開啟時以不可快取的 301 轉到 /contact，保留查詢字串", async () => {
    const response = await open("/collaboration?type=lecture");

    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("http://localhost/contact?type=lecture");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).not.toContain("草稿");
    expect(config.matcher).toContain("/collaboration");
  });

  it("重新發布後立即放行，由頁面回應", async () => {
    await open("/collaboration");
    db.page.mockResolvedValue({ published: true });

    const response = await open("/collaboration");

    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it.each([{ showContact: false }, null])("聯絡頁未開啟（%j）時放行，由頁面回 404", async (settings) => {
    db.settings.mockResolvedValue(settings);

    expect((await open("/collaboration")).headers.get("location")).toBeNull();
  });

  it("尚未建立合作邀約頁視為未發布", async () => {
    db.page.mockResolvedValue(null);

    expect((await open("/collaboration")).status).toBe(301);
  });

  it("讀取失敗時放行，不誤轉址", async () => {
    db.page.mockRejectedValue(new Error("down"));

    expect((await open("/collaboration")).headers.get("location")).toBeNull();
  });

  it("其他路徑不讀取合作邀約狀態", async () => {
    await open("/contact");
    await open("/api/contact");
    await open("/blog/post");

    expect(db.page).not.toHaveBeenCalled();
  });
});
