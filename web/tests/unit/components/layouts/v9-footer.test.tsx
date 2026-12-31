import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { V9Footer } from "@/components/layouts/v9/footer";
import { getV9Shell } from "@/lib/server/storefront-v9";

const navigation = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname }));
vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => <button>切換主題</button> }));
vi.mock("@/components/newsletter-acquisition", () => ({ NewsletterAcquisition: () => <form aria-label="訂閱" /> }));
vi.mock("@/lib/server/storefront-v9", () => ({ getV9Shell: vi.fn() }));

const cta = {
  eyebrow: "", title: "合作嗎？", description: "說明現況", links: [{ label: "聊聊", href: "/contact" }],
  image: { image: "/api/files/cta", alt: "合作照片", focus: { x: 90, y: 20 } },
};
const shell = (patch: object = {}) => vi.mocked(getV9Shell).mockResolvedValue({
  settings: null, siteName: "行銷靈感誌", navItems: [{ href: "/blog", label: "文章" }],
  switches: { showFooterSocial: true, showFooterNewsletter: true }, cta, ...patch,
} as never);
const show = async (pathname = "/") => {
  navigation.pathname = pathname;
  return render(await V9Footer({}));
};

describe("V9 頁尾與合作區塊", () => {
  beforeEach(() => vi.clearAllMocks());

  it("合作區塊在頁尾之前，圖片標記位置", async () => {
    shell();
    const { container } = await show("/blog");
    const region = screen.getByRole("region", { name: "合作嗎？" });
    expect(within(region).getByRole("link", { name: "聊聊" })).toHaveAttribute("href", "/contact");
    await within(region).findByAltText("合作照片");
    expect(container.querySelector('[data-placement="cta"] img')).toHaveAttribute("alt", "合作照片");
    expect(screen.getByRole("contentinfo")).not.toContainElement(region);
  });

  it.each(["/contact", "/contact/"])("聯絡頁 %s 不顯示合作區塊", async (pathname) => {
    shell();
    await show(pathname);
    expect(screen.queryByRole("region", { name: "合作嗎？" })).toBeNull();
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
  });

  it("沒有圖片時用深綠底的版面；沒有內容時不輸出", async () => {
    shell({ cta: { ...cta, image: null } });
    const { container, unmount } = await show();
    expect(screen.getByRole("region", { name: "合作嗎？" })).toBeInTheDocument();
    expect(container.querySelector(".v9-slot")).toBeNull();
    unmount();
    shell({ cta: null });
    await show();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("頁尾有導覽、隱私權說明與深色切換", async () => {
    shell();
    await show();
    const nav = screen.getByRole("navigation", { name: "頁尾導覽" });
    expect(within(nav).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/blog", "/privacy"]);
    expect(screen.getByRole("button", { name: /切換主題/ })).toBeInTheDocument();
  });
});
