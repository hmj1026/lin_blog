import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LAYOUT_COMPONENTS } from "@/components/layouts";
import { siteSettingsQueries } from "@/lib/server-queries";
import { HOMEPAGE_LAYOUTS } from "@/modules/site-appearance/domain";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";

const navigation = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname }));
vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => <button>切換主題</button> }));
vi.mock("@/components/newsletter-acquisition", () => ({ NewsletterAcquisition: ({ placement }: { placement?: string }) => <form aria-label="訂閱" data-placement={placement} /> }));
vi.mock("@/lib/server-queries", async () => ({
  postsQueries: { listPublishedPostsPaginated: async () => ({ pagination: { total: 0 } }) },
  sitePagesQueries: { getCollaboration: async () => ({ published: false }), getServices: async () => ({ published: false }) },
  siteAppearanceQueries: {
    getHomepage: async () => (await import("@/modules/site-appearance/domain/homepage")).DEFAULT_HOMEPAGE,
    getLayoutContent: async () => ({ arrangements: {}, sectionExtras: {}, placements: {} }),
  },
  siteSettingsQueries: { getDefault: vi.fn() },
}));
vi.mock("@/lib/server/tools-page", () => ({ listPublicTools: async () => [], hasPublishedTools: async () => false }));

describe.each(HOMEPAGE_LAYOUTS)("%s 頁尾", (layout) => {
  /** 以指定設定與路徑顯示頁尾。 */
  async function renderFooter(settings: object | null, pathname = "/") {
    navigation.pathname = pathname;
    vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue(settings as never);
    return render(await LAYOUT_COMPONENTS[layout].Footer({}));
  }

  beforeEach(() => vi.clearAllMocks());

  it("顯示標語、聯絡信箱、社群與版權", async () => {
    await renderFooter({
      siteName: "行銷靈感誌", siteTagline: "讓知識成為靈感", contactEmail: "hi@example.com", copyrightText: "Sing",
      showFacebook: true, facebookUrl: "https://facebook.com/demo",
    });
    expect(screen.getByText("讓知識成為靈感")).toBeVisible();
    expect(screen.getByRole("link", { name: "hi@example.com" })).toHaveAttribute("href", "mailto:hi@example.com");
    expect(screen.getByRole("link", { name: "Facebook" })).toBeVisible();
    expect(screen.getByText(/行銷靈感誌｜Sing/)).toBeVisible();
    expect(screen.getByRole("link", { name: "隱私權說明" })).toHaveAttribute("href", "/privacy");
  });

  it("欄位留空時不補上程式內的文案或信箱", async () => {
    const { container } = await renderFooter(null);
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(container).not.toHaveTextContent(/歡迎|社群|內容/);
    expect(container.querySelector("#footer-contact")).toBeInTheDocument();
  });

  // 筆記風的頁尾不放訂閱表單，只在文章與案例內頁提供
  it.each(["/", "/blog", "/cases", "/category/life", "/search"])("%s 依版型顯示一個或不顯示訂閱表單", async (pathname) => {
    await renderFooter(null, pathname);
    if (layout === "NOTEBOOK") {
      expect(screen.queryByRole("form", { name: "訂閱" })).toBeNull();
      return;
    }
    // getByRole 只在恰好一個表單時成功
    expect(screen.getByRole("form", { name: "訂閱" })).toHaveAttribute("data-placement", "FOOTER");
  });

  it.each(["/blog/demo", "/cases/demo", "/newsletter/confirm", "/newsletter/manage"])("%s 不顯示訂閱表單", async (pathname) => {
    await renderFooter(null, pathname);
    expect(screen.queryByRole("form", { name: "訂閱" })).toBeNull();
  });

  it("關閉社群連結與電子報後不顯示，其他內容照常；草稿預覽以草稿的開關為準", async () => {
    const settings = { contactEmail: "hi@example.com", showFacebook: true, facebookUrl: "https://facebook.com/demo" };
    const { unmount } = await renderFooter({ ...settings, showFooterSocial: false, showFooterNewsletter: false });
    expect(screen.queryByRole("link", { name: "Facebook" })).toBeNull();
    expect(screen.queryByRole("form", { name: "訂閱" })).toBeNull();
    expect(screen.getByRole("link", { name: "hi@example.com" })).toBeVisible();
    unmount();

    vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue(settings as never);
    render(await LAYOUT_COMPONENTS[layout].Footer({ homepage: { ...DEFAULT_HOMEPAGE, showFooterSocial: false } }));
    expect(screen.queryByRole("link", { name: "Facebook" })).toBeNull();
  });

  it("讀取失敗時拋錯，不以預設內容呈現", async () => {
    vi.mocked(siteSettingsQueries.getDefault).mockRejectedValue(new Error("db down"));
    await expect(LAYOUT_COMPONENTS[layout].Footer({})).rejects.toThrow("db down");
  });
});
