import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Navbar } from "@/components/layouts/classic/navbar";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getSettings: vi.fn(),
  listActiveCategories: vi.fn(),
}));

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
}));

vi.mock("@/components/layouts/classic/navbar-client", () => ({
  NavbarClient: ({ navItems, siteInfo }: { siteInfo?: { siteName?: string }; navItems: Array<{ label: string }> }) => (
    <nav>{siteInfo?.siteName}{navItems.map((item) => <span key={item.label}>{item.label}</span>)}</nav>
  ),
}));

describe("Navbar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSettings.mockResolvedValue({ showBlogLink: false, showAbout: true });
    mocks.listActiveCategories.mockResolvedValue([]);
  });

  it("站名留空時仍可透過網域名稱返回首頁", async () => {
    mocks.getSettings.mockResolvedValue(null);
    render(await Navbar());
    expect(screen.getByText(new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").hostname)).toBeVisible();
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
