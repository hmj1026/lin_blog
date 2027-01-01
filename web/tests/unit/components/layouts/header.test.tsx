import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LAYOUT_COMPONENTS } from "@/components/layouts";
import { useAdminEntry } from "@/hooks/use-admin-entry";
import { siteAppearanceQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { HOMEPAGE_LAYOUTS, SITE_LAYOUT_REGISTRY } from "@/modules/site-appearance/domain";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";

const navigation = vi.hoisted(() => ({ pathname: "/about" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname }));
vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => <button>切換主題</button> }));
vi.mock("@/hooks/use-admin-entry", () => ({ useAdminEntry: vi.fn(() => null) }));
vi.mock("@/lib/server-queries", () => ({
  postsQueries: { listPublishedPostsPaginated: async () => ({ pagination: { total: 1 } }) },
  sitePagesQueries: { getCollaboration: vi.fn(), getServices: vi.fn() },
  siteAppearanceQueries: { getHomepage: vi.fn() },
  siteSettingsQueries: { getDefault: vi.fn() },
}));
vi.mock("@/lib/server/tools-page", () => ({ listPublicTools: async () => [], hasPublishedTools: async () => false }));

const navLabels = () => within(screen.getByRole("navigation", { name: "主要導覽" })).getAllByRole("link").map((link) => link.textContent);
const [blog, services, about, cases, , contact, collaboration] = DEFAULT_HOMEPAGE.navItems;

describe.each(HOMEPAGE_LAYOUTS)("%s 頁首", (layout) => {
  const renderHeader = async () => render(await LAYOUT_COMPONENTS[layout].Header({}));
  const menuButton = () => screen.getByRole("button", { name: "選單" });

  beforeEach(() => {
    vi.clearAllMocks();
    navigation.pathname = "/about";
    vi.mocked(useAdminEntry).mockReturnValue(null);
    vi.mocked(sitePagesQueries.getCollaboration).mockResolvedValue({ published: true } as never);
    vi.mocked(sitePagesQueries.getServices).mockResolvedValue({ published: true } as never);
    vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue(DEFAULT_HOMEPAGE);
    vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue({ siteName: "行銷靈感誌", showAbout: true, showContact: true } as never);
  });

  it(`預設導覽為四個項目（${SITE_LAYOUT_REGISTRY[layout].label}）`, async () => {
    await renderHeader();
    expect(navLabels()).toEqual(["文章總覽", "關於我", "實戰案例", "合作聯絡"]);
  });

  it("依設定的名稱與順序列出已發布的頁面", async () => {
    vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue({
      ...DEFAULT_HOMEPAGE,
      navItems: [contact, { ...about, label: "關於 Sing" }, blog, { ...cases, enabled: false }, { ...collaboration, enabled: true }],
    });
    vi.mocked(sitePagesQueries.getCollaboration).mockResolvedValue({ published: false } as never);
    await renderHeader();
    expect(navLabels()).toEqual(["合作聯絡", "關於 Sing", "文章總覽"]);
  });

  it.each([[true, true], [false, false]])("開啟服務項目的導覽後，頁面公開（%s）時才列出", async (published, listed) => {
    vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue({ ...DEFAULT_HOMEPAGE, navItems: [blog, { ...services, enabled: true }, about] });
    vi.mocked(sitePagesQueries.getServices).mockResolvedValue({ published } as never);
    await renderHeader();
    expect(navLabels().includes("服務項目")).toBe(listed);
  });

  it("文章總覽與關於我只由站點設定控制", async () => {
    vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue({
      ...DEFAULT_HOMEPAGE, navItems: DEFAULT_HOMEPAGE.navItems.map((item) => ({ ...item, enabled: false })),
    });
    await renderHeader();
    expect(navLabels()).toEqual(["文章總覽", "關於我"]);
  });

  it("讀取失敗時拋錯，不回退成預設導覽", async () => {
    vi.mocked(sitePagesQueries.getCollaboration).mockRejectedValue(new Error("db down"));
    await expect(LAYOUT_COMPONENTS[layout].Header({})).rejects.toThrow("db down");
  });

  it("標示目前頁面並可前往搜尋", async () => {
    await renderHeader();
    expect(screen.getByRole("link", { name: "關於我" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "文章總覽" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "搜尋" })).toHaveAttribute("href", "/search");
  });

  it("關閉搜尋入口後頁首不列出搜尋，導覽照常", async () => {
    vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue({ siteName: "行銷靈感誌", showSearchEntry: false } as never);
    await renderHeader();
    expect(screen.queryByRole("link", { name: "搜尋" })).toBeNull();
    expect(navLabels()).toContain("文章總覽");
  });

  it("手機選單只用鍵盤開啟，Escape 關閉後焦點回到按鈕", async () => {
    await renderHeader();
    const toggle = menuButton();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    toggle.focus();
    await userEvent.keyboard("{Enter}");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.tab();
    expect(within(screen.getByRole("navigation", { name: "手機選單" })).getByRole("link", { name: "文章總覽" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("navigation", { name: "手機選單" })).toBeNull();
    expect(toggle).toHaveFocus();
  });

  it("換頁後收起手機選單", async () => {
    const { rerender } = await renderHeader();
    await userEvent.click(menuButton());
    navigation.pathname = "/blog";
    rerender(await LAYOUT_COMPONENTS[layout].Header({}));
    expect(screen.queryByRole("navigation", { name: "手機選單" })).toBeNull();
  });

  it("管理者可進入後台", async () => {
    vi.mocked(useAdminEntry).mockReturnValue({ email: "admin@example.com", roleName: "管理者" });
    await renderHeader();
    await userEvent.click(menuButton());
    expect(within(screen.getByRole("navigation", { name: "手機選單" })).getByRole("link", { name: "後台" })).toHaveAttribute("href", "/admin");
  });
});
