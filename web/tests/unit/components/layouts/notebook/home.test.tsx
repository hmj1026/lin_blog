import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NotebookHome } from "@/components/layouts/notebook/home";
import { DEFAULT_HOMEPAGE, type HomeSection, type HomeSectionKey } from "@/modules/site-appearance/domain/homepage";

vi.mock("@/components/content-image", () => ({
  ContentImage: ({ src, alt, className }: { src: string; alt: string; className?: string }) => <span className={className} data-testid="image" data-src={src} aria-label={alt} />,
}));

const tile = (n: number, patch: object = {}) =>
  ({ href: `/blog/${n}`, title: `文章 ${n}`, category: "策略", image: "/api/files/a", ...patch });
const tiles = (count: number, patch: object = {}) => Array.from({ length: count }, (_, i) => tile(i + 1, patch));

/** 以預設設定建立一個可顯示的區塊。 */
function view(key: HomeSection["key"], patch: object = {}) {
  return { ...DEFAULT_HOMEPAGE.sections.find((section) => section.key === key)!, links: [], posts: [], topics: [], ...patch };
}
const renderHome = (...sections: ReturnType<typeof view>[]) => render(<NotebookHome siteName="站名" sections={sections} />);
const region = (name: string) => screen.getByRole("region", { name });
const links = (name: string) => within(region(name)).getAllByRole("link");

/** 六個區塊都有內容。 */
const ALL: Record<HomeSectionKey, object> = {
  hero: { title: "讓知識成為靈感", description: "說明", image: "/images/a.png", imageAlt: "主視覺", links: [{ label: "探索文章", href: "/blog" }] },
  featured: { posts: tiles(3) },
  topics: { topics: [{ label: "行銷策略", href: "/category/strategy" }] },
  latest: { posts: tiles(5), links: [{ label: "所有文章", href: "/blog" }] },
  // 未指定案例：整區不呈現
  cases: {},
  about: { title: "嗨，我是 Sing。", links: [{ label: "關於我", href: "/about" }] },
  life: { posts: tiles(3, { category: null }), links: [{ label: "更多日常", href: "/life" }] },
};

describe("筆記風首頁", () => {
  it("六個區塊依傳入順序顯示，全頁只有一個主標題", () => {
    const { container } = renderHome(...(Object.keys(ALL) as HomeSectionKey[]).map((key) => view(key, ALL[key])));
    expect(Array.from(container.querySelectorAll("section")).map((section) => section.getAttribute("aria-label")))
      .toEqual(["讓知識成為靈感", "編輯精選", "探索知識主題", "最新文章", "嗨，我是 Sing。", "生活靈感"]);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "讓知識成為靈感" })).toBeVisible();
    expect(links("生活靈感")[0]).toHaveAttribute("href", "/life");
    expect(container.querySelector("[data-flush-bottom]")).toBeInTheDocument();
  });

  it("沒有主視覺標題時以站名作為主標題", () => {
    renderHome(view("latest", { posts: tiles(1) }));
    expect(screen.getByRole("heading", { level: 1, name: "站名" })).toBeInTheDocument();
  });

  it.each([0, 1, 2, 3])("%i 篇精選時逐篇列出，不留空格", (count) => {
    // 沒有精選的區塊在讀取資料時就略過
    renderHome(...(count ? [view("featured", { posts: tiles(count) })] : []), view("latest", { posts: tiles(1) }));
    if (!count) return expect(screen.queryByRole("region", { name: "編輯精選" })).toBeNull();
    expect(links("編輯精選")).toHaveLength(count);
    expect(within(region("編輯精選")).getAllByRole("heading", { level: 3 })).toHaveLength(count);
  });

  it.each([1, 2, 3, 4, 5, 6])("%i 篇最新文章：第一篇大卡，其餘清單，不留空格", (count) => {
    renderHome(view("latest", { posts: tiles(count) }));
    const section = region("最新文章");
    expect(within(section).getAllByRole("link")).toHaveLength(count);
    expect(within(section).queryAllByRole("listitem")).toHaveLength(count - 1);
    // 只有大卡放圖片；清單只有文字
    expect(within(section).getAllByTestId("image")).toHaveLength(1);
    // 清單兩欄，落單的最後一則佔滿整列
    for (const item of within(section).queryAllByRole("listitem")) {
      expect(item).toHaveClass("md:[&:last-child:nth-child(odd)]:col-span-2");
    }
  });

  it("沒有封面的卡片只有文字，不載入圖片也不留圖框", () => {
    const { container } = renderHome(
      view("featured", { posts: tiles(3, { image: null }) }),
      view("latest", { posts: tiles(2, { image: null }) }),
      view("life", { posts: tiles(2, { image: null }) }),
    );
    expect(screen.queryByTestId("image")).toBeNull();
    expect(container.querySelector("[data-cover]")).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(7);
  });

  it("眉標與貼紙只在有填寫時顯示", () => {
    const { rerender, container } = renderHome(view("latest", { title: "", posts: [tile(1, { category: null })] }));
    expect(region("最新文章")).toHaveTextContent(/^文章 1$/);
    expect(container.querySelector(".notebook-sticker")).toBeNull();

    rerender(<NotebookHome siteName="站名" sections={(["hero", "featured", "latest"] as const).map((key) =>
      view(key, { ...ALL[key], eyebrow: `${key} 眉標`, sticker: `${key} 貼紙` }))} />);
    for (const text of ["hero", "featured", "latest"]) {
      expect(screen.getByText(`${text} 眉標`)).toBeVisible();
      expect(screen.getByText(`${text} 貼紙`)).toBeVisible();
    }
  });

  it("裝飾不含文字內容，不會被輔助科技讀出", () => {
    const { container } = renderHome(view("latest", { posts: tiles(2) }), view("hero", ALL.hero));
    for (const arrow of container.querySelectorAll("[aria-hidden]")) expect(arrow).toHaveTextContent("↗");
    expect(region("最新文章")).not.toHaveTextContent(/0[1-9]|JUST IN|EDITOR/);
  });

  it("站外連結不使用站內導覽", () => {
    renderHome(view("about", { title: "嗨", links: [{ label: "寫信", href: "mailto:a@example.com" }] }));
    expect(screen.getByRole("link", { name: "寫信" })).toHaveAttribute("href", "mailto:a@example.com");
  });

  it.each([["featured", 1], ["featured", 2], ["featured", 3], ["latest", 1], ["life", 3]] as const)("%s 的 %i 篇文章封面圖框都是 1:1", (key, count) => {
    const { container } = renderHome(view(key, { posts: tiles(count) }));
    const covers = container.querySelectorAll("[data-cover]");
    expect(covers).toHaveLength(count);
    for (const image of screen.getAllByTestId("image")) expect(image).toHaveClass("object-contain");
    for (const cover of covers) expect(cover).toHaveClass("aspect-square");
  });

  it.each([
    ["hero", { image: "/images/a.png", imageAlt: "圖" }], ["about", { image: "/images/a.png", imageAlt: "圖" }],
  ] as const)("%s 的圖框是 1:1", (key, patch) => {
    renderHome(view(key, patch));
    expect(screen.getByTestId("image")).toHaveClass("object-contain");
    expect(screen.getByTestId("image").parentElement).toHaveClass("aspect-square");
  });

  it("精選案例的圖框與案例封面同為 16:9", () => {
    const patch = { featuredCase: { href: "/cases/a", title: "案例", excerpt: "摘要", image: "/api/files/a", imageAlt: "案例封面", info: null } };
    renderHome(view("cases", patch));
    expect(screen.getByTestId("image")).toHaveClass("object-contain");
    expect(screen.getByTestId("image").parentElement).toHaveClass("aspect-video");
  });
});
