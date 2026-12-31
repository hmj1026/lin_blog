import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EditorialHome } from "@/components/layouts/editorial/home";
import { DEFAULT_HOMEPAGE, type HomeSection } from "@/modules/site-appearance/domain/homepage";

vi.mock("@/components/content-image", () => ({
  ContentImage: ({ src, alt, className }: { src: string; alt: string; className?: string }) => <span className={className} data-testid="image" data-src={src} aria-label={alt} />,
}));

const tile = (n: number) => ({ href: `/blog/${n}`, title: `文章 ${n}`, category: n === 1 ? "策略" : null, image: n === 1 ? "/api/files/a" : null });

/** 以預設設定建立一個可顯示的區塊。 */
function view(key: HomeSection["key"], patch: object = {}) {
  return { ...DEFAULT_HOMEPAGE.sections.find((section) => section.key === key)!, links: [], posts: [], topics: [], ...patch };
}

describe("編輯風首頁", () => {
  it("主視覺標題是唯一的主標題", () => {
    render(<EditorialHome siteName="行銷靈感誌" sections={[view("hero", { title: "讓知識成為靈感", links: [{ label: "探索文章", href: "/blog" }] }), view("latest", { posts: [tile(1)] })]} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "讓知識成為靈感" })).toBeVisible();
    expect(screen.getByRole("link", { name: "探索文章" })).toHaveAttribute("href", "/blog");
  });

  it.each([
    ["沒有主視覺", []],
    ["主視覺沒有標題", [view("hero", { image: "/images/a.png", imageAlt: "主視覺" })]],
  ])("%s時以站名作為主標題", (_name, sections) => {
    render(<EditorialHome siteName="行銷靈感誌" sections={sections} />);
    expect(screen.getByRole("heading", { level: 1, name: "行銷靈感誌" })).toBeInTheDocument();
  });

  it("主視覺有兩個連結時並排並留間距；只有一個時不多包一層", () => {
    const [first, second] = [{ label: "看文章", href: "/blog" }, { label: "看服務", href: "/services" }];
    const { unmount } = render(<EditorialHome siteName="站名" sections={[view("hero", { title: "標題", links: [first, second] })]} />);
    const group = screen.getByRole("link", { name: "看文章" }).parentElement!;
    expect(group).toContainElement(screen.getByRole("link", { name: "看服務" }));
    expect(group).toHaveClass("flex", "flex-wrap", "gap-3");
    expect(group).not.toContainElement(screen.getByRole("heading", { level: 1 }));
    unmount();
    render(<EditorialHome siteName="站名" sections={[view("hero", { title: "標題", links: [first] })]} />);
    expect(screen.getByRole("link", { name: "看文章" }).parentElement).toContainElement(screen.getByRole("heading", { level: 1 }));
  });

  it("留空的文案不顯示，也不改用程式內的文案", () => {
    render(<EditorialHome siteName="站名" sections={[view("latest", { title: "", posts: [tile(2)] })]} />);
    const region = screen.getByRole("region", { name: "最新文章" });
    expect(within(region).queryByRole("heading", { level: 2 })).toBeNull();
    expect(region).toHaveTextContent(/^文章 2$/);
  });

  it("卡片只有圖片、分類與標題，沒有封面時不載入圖片", () => {
    render(<EditorialHome siteName="站名" sections={[view("featured", { posts: [tile(1), tile(2), tile(3)] })]} />);
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["策略文章 1", "文章 2", "文章 3"]);
    expect(screen.getAllByTestId("image")).toHaveLength(1);
  });

  it("站外連結不使用站內導覽", () => {
    render(<EditorialHome siteName="站名" sections={[view("about", { title: "嗨", links: [{ label: "寫信", href: "mailto:a@example.com" }, { label: "作品", href: "https://example.com" }] })]} />);
    expect(screen.getByRole("link", { name: "寫信" })).toHaveAttribute("href", "mailto:a@example.com");
    expect(screen.getByRole("link", { name: "作品" })).toHaveAttribute("href", "https://example.com");
  });

  it("各區有填寫眉標與貼紙時顯示", () => {
    const filled = (key: HomeSection["key"], patch: object) => view(key, { eyebrow: `${key} 眉標`, sticker: `${key} 貼紙`, ...patch });
    render(<EditorialHome siteName="站名" sections={[
      filled("hero", { title: "主標" }), filled("featured", { title: "", posts: [tile(1)] }),
      filled("topics", { topics: [{ label: "主題", href: "/category/a" }] }), filled("latest", { posts: [tile(2)] }),
      filled("about", { title: "關於" }), filled("life", { posts: [tile(3)] }),
    ]} />);
    for (const key of ["hero", "featured", "topics", "latest", "about", "life"]) {
      expect(screen.getByText(`${key} 眉標`)).toBeVisible();
      expect(screen.getByText(`${key} 貼紙`)).toBeVisible();
    }
  });

  it("知識主題列出分類連結", () => {
    render(<EditorialHome siteName="站名" sections={[view("topics", { topics: [{ label: "SEO／AIO／GEO", href: "/category/seo-aio-geo" }] })]} />);
    expect(within(screen.getByRole("region", { name: "探索知識主題" })).getByRole("link", { name: "SEO／AIO／GEO" })).toHaveAttribute("href", "/category/seo-aio-geo");
  });

  it.each([["featured", 1], ["featured", 2], ["featured", 3], ["latest", 3], ["life", 3]] as const)("%s 的 %i 篇文章封面圖框都是 1:1", (key, count) => {
    render(<EditorialHome siteName="站名" sections={[view(key, { posts: Array.from({ length: count }, (_, i) => ({ ...tile(i + 1), image: "/api/files/a" })) })]} />);
    const covers = screen.getAllByTestId("image");
    expect(covers).toHaveLength(count);
    for (const image of screen.getAllByTestId("image")) expect(image).toHaveClass("object-contain");
    for (const cover of covers) expect(cover.parentElement).toHaveClass("aspect-square");
  });

  it.each([
    ["hero", { image: "/images/a.png", imageAlt: "圖" }], ["about", { image: "/images/a.png", imageAlt: "圖" }],
  ] as const)("%s 的圖框是 1:1", (key, patch) => {
    render(<EditorialHome siteName="站名" sections={[view(key, patch)]} />);
    expect(screen.getByTestId("image")).toHaveClass("object-contain");
    expect(screen.getByTestId("image").parentElement).toHaveClass("aspect-square");
  });

  it("精選案例的圖框與案例封面同為 16:9", () => {
    const patch = { featuredCase: { href: "/cases/a", title: "案例", excerpt: "摘要", image: "/api/files/a", imageAlt: "案例封面", info: null } };
    render(<EditorialHome siteName="站名" sections={[view("cases", patch)]} />);
    expect(screen.getByTestId("image")).toHaveClass("object-contain");
    expect(screen.getByTestId("image").parentElement).toHaveClass("aspect-video");
  });
});
