import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorialHome } from "@/components/layouts/editorial/home";
import { NotebookHome } from "@/components/layouts/notebook/home";
import type { HomeSectionView } from "@/lib/server/storefront";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";

const featuredCase = {
  href: "/cases/demo", title: "精選的案例", excerpt: "案例摘要", image: null as string | null, imageAlt: "",
  info: { industry: { name: "醫療服務", slug: "medical" }, metrics: [{ name: "觸及", value: "+804", period: "2026", basis: "後台" }], brandName: "公開品牌", cover: null },
};
const view = (image: string | null): HomeSectionView => ({
  ...DEFAULT_HOMEPAGE.sections.find(({ key }) => key === "cases")!,
  eyebrow: "眉標文字", sticker: "貼紙文字", links: [{ label: "所有案例", href: "/cases" }],
  posts: [], topics: [], featuredCase: { ...featuredCase, image, imageAlt: image ? "封面說明" : "" },
});

describe.each([["編輯風", EditorialHome], ["筆記風", NotebookHome]])("%s首頁的精選案例", (_name, Home) => {
  it("顯示產業、標題、摘要與公開指標並連到案例頁；沒有封面時是純文字卡片", () => {
    render(<Home siteName="網站" sections={[view(null)]} />);

    const region = screen.getByRole("region", { name: "精選案例" });
    const card = within(region).getByRole("link", { name: /精選的案例/ });
    expect(card).toHaveAttribute("href", "/cases/demo");
    for (const text of ["醫療服務", "公開品牌", "案例摘要", "+804", "觸及"]) expect(card).toHaveTextContent(text);
    expect(within(region).queryByRole("img")).toBeNull();
    expect(region).toHaveTextContent("眉標文字");
    expect(region).toHaveTextContent("貼紙文字");
    expect(within(region).getByRole("link", { name: /所有案例/ })).toHaveAttribute("href", "/cases");
  });

  it("有封面時顯示圖片與替代文字", () => {
    render(<Home siteName="網站" sections={[view("/api/files/a")]} />);

    expect(screen.getByRole("img", { name: "封面說明" })).toBeInTheDocument();
  });

  it("內文帶入的站外圖片直接載入原網址；沒有公開客戶名稱時標示匿名", () => {
    const section = view("https://img.example/a.png");
    render(<Home siteName="網站" sections={[{ ...section, featuredCase: { ...section.featuredCase!, info: { ...featuredCase.info, brandName: null } } }]} />);

    expect(screen.getByRole("img", { name: "封面說明" })).toHaveAttribute("src", "https://img.example/a.png");
    expect(screen.getByRole("link", { name: /精選的案例/ })).toHaveTextContent("客戶名稱已匿名");
  });
});
