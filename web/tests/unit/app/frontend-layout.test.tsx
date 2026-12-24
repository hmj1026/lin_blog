import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import FrontendLayout from "@/app/(frontend)/layout";
import { getActiveLayout } from "@/lib/server/active-layout";

vi.mock("@/lib/server/active-layout", () => ({ getActiveLayout: vi.fn() }));
vi.mock("@/components/layouts/classic/navbar", () => ({ Navbar: () => <header>經典頁首</header> }));
vi.mock("@/components/layouts/classic/footer", () => ({ Footer: () => <footer>經典頁尾</footer> }));
vi.mock("@/components/layouts/editorial/header", () => ({ EditorialHeader: () => <header>編輯風頁首</header> }));
vi.mock("@/components/layouts/editorial/footer", () => ({ EditorialFooter: () => <footer>編輯風頁尾</footer> }));

describe("公開頁共用版面", () => {
  beforeEach(() => vi.clearAllMocks());

  it("以啟用中的版型顯示，訪客看不到預覽提示", async () => {
    vi.mocked(getActiveLayout).mockResolvedValue({ layout: "CLASSIC", previewing: false });
    const { container } = render(await FrontendLayout({ children: "內容" }));
    expect(container.querySelector('[data-site-layout="classic"]')).toHaveTextContent("經典頁首內容經典頁尾");
    expect(screen.queryByRole("complementary", { name: "版型預覽" })).not.toBeInTheDocument();
  });

  it("預覽時可結束預覽", async () => {
    vi.mocked(getActiveLayout).mockResolvedValue({ layout: "EDITORIAL", previewing: true });
    const { container } = render(await FrontendLayout({ children: "內容" }));
    expect(container.querySelector('[data-site-layout="editorial"]')).toHaveTextContent("編輯風頁首內容編輯風頁尾");
    expect(screen.getByRole("link", { name: "結束預覽" })).toHaveAttribute("href", "/api/preview/disable");
  });

  it("讀不到版型時拋錯，不讓回退版面進快取", async () => {
    vi.mocked(getActiveLayout).mockRejectedValue(new Error("db down"));
    await expect(FrontendLayout({ children: "內容" })).rejects.toThrow("db down");
  });
});
