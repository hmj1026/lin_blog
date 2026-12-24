import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EditorialHeader } from "@/components/layouts/editorial/header";
import { EditorialHeaderClient } from "@/components/layouts/editorial/header-client";
import { useAdminEntry } from "@/hooks/use-admin-entry";
import { getPublishedPages } from "@/lib/server/published-pages";
import { siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";

const navigation = vi.hoisted(() => ({ pathname: "/about" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname }));
vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => <button>切換主題</button> }));
vi.mock("@/hooks/use-admin-entry", () => ({ useAdminEntry: vi.fn(() => null) }));
vi.mock("@/lib/server/published-pages", () => ({ getPublishedPages: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({
  siteAppearanceQueries: { getHomepage: vi.fn() },
  siteSettingsQueries: { getDefault: vi.fn() },
}));

const published = { blog: true, about: true, cases: true, collaboration: true, contact: true };
const navLabels = () => within(screen.getByRole("navigation", { name: "主要導覽" })).getAllByRole("link").map((link) => link.textContent);

describe("編輯風頁首", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAdminEntry).mockReturnValue(null);
    vi.mocked(getPublishedPages).mockResolvedValue(published);
    vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue(DEFAULT_HOMEPAGE);
    vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue({ siteName: "行銷靈感誌" } as never);
  });

  it("依設定的名稱與順序列出已發布的頁面", async () => {
    const [blog, about, cases, contact, collaboration] = DEFAULT_HOMEPAGE.navItems;
    vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue({
      ...DEFAULT_HOMEPAGE,
      navItems: [contact, { ...about, label: "關於 Sing" }, blog, { ...cases, enabled: false }, { ...collaboration, enabled: true }],
    });
    vi.mocked(getPublishedPages).mockResolvedValue({ ...published, collaboration: false });
    render(await EditorialHeader());
    expect(navLabels()).toEqual(["合作聯絡", "關於 Sing", "文章總覽"]);
  });

  it("文章總覽與關於我只由站點設定控制", async () => {
    vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue({
      ...DEFAULT_HOMEPAGE, navItems: DEFAULT_HOMEPAGE.navItems.map((item) => ({ ...item, enabled: false })),
    });
    render(await EditorialHeader());
    expect(navLabels()).toEqual(["文章總覽", "關於我"]);
  });

  it("讀取失敗時拋錯，不回退成預設導覽", async () => {
    vi.mocked(getPublishedPages).mockRejectedValue(new Error("db down"));
    await expect(EditorialHeader()).rejects.toThrow("db down");
  });
});

describe("編輯風頁首的操作", () => {
  const props = { siteName: "行銷靈感誌", navItems: [{ href: "/blog", label: "文章總覽" }, { href: "/about", label: "關於我" }] };

  it("標示目前頁面並可前往搜尋", () => {
    render(<EditorialHeaderClient {...props} />);
    expect(screen.getByRole("link", { name: "關於我" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "文章總覽" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "搜尋" })).toHaveAttribute("href", "/search");
  });

  it("手機選單以 Escape 關閉後，焦點回到選單按鈕", async () => {
    render(<EditorialHeaderClient {...props} />);
    const toggle = screen.getByRole("button", { name: "選單" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.tab();
    expect(within(screen.getByRole("navigation", { name: "手機選單" })).getByRole("link", { name: "文章總覽" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("navigation", { name: "手機選單" })).toBeNull();
    expect(toggle).toHaveFocus();
  });

  it("換頁後收起手機選單", async () => {
    const { rerender } = render(<EditorialHeaderClient {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "選單" }));
    navigation.pathname = "/blog";
    rerender(<EditorialHeaderClient {...props} />);
    expect(screen.queryByRole("navigation", { name: "手機選單" })).toBeNull();
  });

  it("管理者可進入後台", () => {
    vi.mocked(useAdminEntry).mockReturnValue({ email: "admin@example.com", roleName: "管理者" });
    render(<EditorialHeaderClient {...props} />);
    expect(screen.getByRole("link", { name: "後台" })).toHaveAttribute("href", "/admin");
  });
});
