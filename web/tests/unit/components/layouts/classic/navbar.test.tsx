import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Navbar } from "@/components/layouts/classic/navbar";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getSettings: vi.fn(),
  listActiveCategories: vi.fn(),
  getHomepage: vi.fn(),
  getServices: vi.fn(),
  hasTools: vi.fn(),
}));

vi.mock("@/lib/server/tools-page", () => ({ hasPublishedTools: mocks.hasTools }));
vi.mock("@/lib/auth", () => ({
  getSession: mocks.getSession,
}));
vi.mock("@/modules/security-admin", () => ({ securityAdminUseCases: {} }));

vi.mock("@/lib/server-queries", () => ({
  postsQueries: {
    listActiveCategories: mocks.listActiveCategories,
  },
  siteSettingsQueries: {
    getDefault: mocks.getSettings,
  },
  siteAppearanceQueries: { getHomepage: mocks.getHomepage },
  sitePagesQueries: { getServices: mocks.getServices },
}));

vi.mock("@/components/layouts/classic/navbar-client", () => ({
  NavbarClient: ({ navItems, siteInfo, showSearch }: { showSearch: boolean; siteInfo?: { siteName?: string }; navItems: Array<{ label: string }> }) => (
    <nav data-search={showSearch}>{siteInfo?.siteName}{navItems.map((item) => <span key={item.label}>{item.label}</span>)}</nav>
  ),
}));

describe("Navbar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSettings.mockResolvedValue({ showBlogLink: false, showAbout: true });
    mocks.listActiveCategories.mockResolvedValue([]);
    mocks.getHomepage.mockResolvedValue({ navItems: [{ key: "services", label: "我的服務", enabled: false }] });
    mocks.getServices.mockResolvedValue({ published: true });
    mocks.hasTools.mockResolvedValue(false);
  });

  it("工具箱導覽關閉時不查詢工具", async () => {
    await Navbar();
    expect(mocks.hasTools).not.toHaveBeenCalled();
  });

  it.each([
    [true, 1, true],
    [true, 0, false],
    [false, 1, false],
  ])("工具箱的導覽開關為 %s、上架工具 %i 個時，列出為 %s", async (enabled, count, listed) => {
    mocks.getHomepage.mockResolvedValue({ navItems: [{ key: "tools", label: "我的工具", enabled }] });
    mocks.hasTools.mockResolvedValue(count > 0);
    render(await Navbar());
    expect(screen.queryByText("我的工具") !== null).toBe(listed);
  });

  it.each([
    [true, true, true],
    [true, false, false],
    [false, true, false],
  ])("服務項目的導覽開關為 %s、頁面公開為 %s 時，列出為 %s", async (enabled, published, listed) => {
    mocks.getHomepage.mockResolvedValue({ navItems: [{ key: "services", label: "我的服務", enabled }] });
    mocks.getServices.mockResolvedValue({ published });
    render(await Navbar());
    expect(screen.queryByText("我的服務") !== null).toBe(listed);
  });

  it("站名留空時仍可透過網域名稱返回首頁", async () => {
    mocks.getSettings.mockResolvedValue(null);
    render(await Navbar());
    expect(screen.getByText(new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").hostname)).toBeVisible();
  });

  it.each([[{}, "true"], [{ showSearchEntry: false }, "false"]])("設定為 %o 時，搜尋欄位的顯示為 %s", async (settings, shown) => {
    mocks.getSettings.mockResolvedValue(settings);
    render(await Navbar());
    expect(screen.getByRole("navigation")).toHaveAttribute("data-search", shown);
  });

  it("不在伺服器端讀取登入狀態，公開頁才能快取", async () => {
    await Navbar();

    expect(mocks.getSession).not.toHaveBeenCalled();
  });

  it.each([
    ["站點設定", mocks.getSettings],
    ["導覽分類", mocks.listActiveCategories],
  ])("%s讀取失敗時拋錯，不回退成預設導覽", async (_name, read) => {
    read.mockRejectedValue(new Error("db down"));

    await expect(Navbar()).rejects.toThrow("db down");
  });
});
