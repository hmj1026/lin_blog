import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Footer } from "@/components/layouts/classic/footer";

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  listActiveCategories: vi.fn(),
  getHomepage: vi.fn(),
  hasTools: vi.fn(),
}));

vi.mock("@/lib/server-queries", () => ({
  postsQueries: { listActiveCategories: mocks.listActiveCategories },
  siteSettingsQueries: { getDefault: mocks.getSettings },
  siteAppearanceQueries: { getHomepage: mocks.getHomepage },
}));
vi.mock("@/lib/server/tools-page", () => ({ hasPublishedTools: mocks.hasTools }));
vi.mock("@/components/logo", () => ({ Logo: () => <div>Logo</div> }));
vi.mock("@/components/social-links", () => ({ SocialLinks: () => null }));

describe("Footer", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getSettings.mockResolvedValue(null);
    mocks.listActiveCategories.mockResolvedValue([]);
    mocks.getHomepage.mockResolvedValue({ navItems: [] });
    mocks.hasTools.mockResolvedValue(false);
  });

  it("工具箱導覽關閉時不查詢工具", async () => {
    await Footer();
    expect(mocks.hasTools).not.toHaveBeenCalled();
  });

  it.each([
    [true, 1, true],
    [true, 0, false],
    [false, 1, false],
  ])("工具箱的導覽開關為 %s、上架工具 %i 個時，快速導覽列出為 %s", async (enabled, count, listed) => {
    mocks.getHomepage.mockResolvedValue({ navItems: [{ key: "tools", label: "我的工具", enabled }] });
    mocks.hasTools.mockResolvedValue(count > 0);
    render(await Footer());
    expect(screen.queryByRole("link", { name: "我的工具" }) !== null).toBe(listed);
  });

  it.each([
    ["站點設定", mocks.getSettings],
    ["導覽分類", mocks.listActiveCategories],
  ])("%s讀取失敗時拋錯，不以預設內容呈現", async (_name, read) => {
    read.mockRejectedValue(new Error("db down"));

    await expect(Footer()).rejects.toThrow("db down");
  });

  it("生活分類連到生活總覽，專業分類連到分類頁", async () => {
    mocks.listActiveCategories.mockResolvedValue([
      { slug: "daily", name: "日常", purpose: "LIFE" }, { slug: "work", name: "工作", purpose: "PROFESSIONAL" },
    ]);
    render(await Footer());

    expect(screen.getByRole("link", { name: "分類：日常" })).toHaveAttribute("href", "/life/daily");
    expect(screen.getByRole("link", { name: "分類：工作" })).toHaveAttribute("href", "/category/work");
  });

  it("沒有任何導覽分類時不顯示寫死的分類連結", async () => {
    render(await Footer());

    expect(screen.queryByText(/^分類：/)).toBeNull();
    const link = screen.getByRole("link", { name: "隱私權說明" });
    expect(link).toHaveAttribute("href", "/privacy");
    expect(link).not.toHaveAttribute("tabindex", "-1");
  });
});
