import { render, screen } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import ImageResize from "tiptap-extension-resize-image";
import { expect, it } from "vitest";
import { PageHeader } from "@/components/layouts/v9/page-header";

const image = { image: "/api/files/photo", alt: "頁首照片", focus: { x: 80, y: 30 } };

it("頁首標示位置與焦點，清空圖片時只留下標題和說明", () => {
  const props = { title: "文章", description: "最新消息", placement: "blog-header" } as const;
  const { container, rerender } = render(<PageHeader {...props} image={image} />);
  expect(container.querySelector<HTMLElement>('[data-placement="blog-header"]')?.style.getPropertyValue("--v9-focus")).toBe("80% 30%");
  rerender(<PageHeader {...props} image={{ ...image, image: "" }} />);
  expect(container.querySelector(".v9-slot")).toBeNull();
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("文章");
  expect(screen.getByText("最新消息")).toBeVisible();
});

import { V9PostList } from "@/components/layouts/v9/templates/post-list";

const pagination = { page: 1, total: 0, totalPages: 0 };
const empty = { slug: "empty", name: "空分類", id: "1" };
const listed = { slug: "news", name: "消息", id: "2" };

it("文章總覽不列網址選中的空分類，保留搜尋及清除篩選", () => {
  render(<V9PostList kind="blog" posts={[]} pagination={pagination} categoryCount={1} chips={[listed, empty]}
    activeCategory={empty} unknownCategory={false} tags={[]} activeTag={undefined} paginationQueryParams={{}} />);
  expect(screen.queryByRole("link", { name: empty.name })).toBeNull();
  expect(screen.getByRole("link", { name: listed.name })).toHaveAttribute("href", "/blog?category=news");
  expect(screen.getByRole("searchbox")).toHaveAttribute("name", "q");
  expect(screen.getByRole("link", { name: "清除篩選" })).toHaveAttribute("href", "/blog");
});

it("生活空分類仍有標題，但不列入篩選", () => {
  render(<V9PostList kind="life" title="生活" category={empty} categories={[listed, empty]} posts={[]} pagination={pagination} />);
  expect(screen.getByRole("heading")).toHaveTextContent(empty.name);
  expect(screen.queryByRole("link", { name: empty.name })).toBeNull();
  expect(screen.getByRole("link", { name: listed.name })).toHaveAttribute("href", "/life/news");
});

it("搜尋超出頁碼可回到同一關鍵字的第一頁", () => {
  render(<V9PostList kind="search" query="A&B" result={{ kind: "results", query: "A&B", page: 2, pageSize: 10, total: 1, items: [] }} />);
  expect(screen.getByRole("link", { name: "回到第一頁" })).toHaveAttribute("href", "/search?q=A%26B&page=1");
});

import { V9CaseList } from "@/components/layouts/v9/templates/case-list";

it("有兩種公開產業才顯示篩選，換頁保留選取產業", () => {
  const props = { cases: [], activeSlug: listed.slug, pagination: { page: 1, total: 11, totalPages: 2 } };
  const { rerender } = render(<V9CaseList {...props} industries={[listed]} />);
  expect(screen.queryByRole("navigation", { name: "依產業篩選" })).toBeNull();
  rerender(<V9CaseList {...props} industries={[listed, empty]} />);
  expect(screen.getByRole("link", { name: listed.name })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "下一頁" })).toHaveAttribute("href", "/cases?industry=news&page=2");
});

import { V9Contact } from "@/components/layouts/v9/templates/contact";

it("聯絡表單關閉時仍保留聯絡方式和自訂標題", () => {
  render(<V9Contact title="邀請合作" description="來信聊聊" email="hello@example.com" settings={null}
    form={{ available: false, types: [], services: [] }} typeParam={null} serviceParam={null} headerImage={image} />);
  expect(screen.getByRole("heading")).toHaveTextContent("邀請合作");
  expect(screen.getByRole("link")).toHaveAttribute("href", "mailto:hello@example.com");
  expect(document.querySelector('[data-placement="contact-header"]')).toBeInTheDocument();
  expect(document.querySelector("form")).toBeNull();
});

import { V9ToolList } from "@/components/layouts/v9/templates/tool-list";

it("工具箱頁首有圖片時顯示圖片，未設定時是純文字頁首", () => {
  const { container, rerender } = render(<V9ToolList tools={[]} />);
  expect(container.querySelector(".v9-slot")).toBeNull();
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("行銷工具箱");
  rerender(<V9ToolList tools={[]} headerImage={image} />);
  expect(container.querySelector('[data-placement="tools-header"]')).toBeInTheDocument();
});

import { V9Case } from "@/components/layouts/v9/templates/case";
import { V9ContentPage } from "@/components/layouts/v9/templates/content-page";
import { V9Services } from "@/components/layouts/v9/templates/services";
import { V9Post } from "@/components/layouts/v9/templates/post";
import { prepareForRender } from "@/lib/content-pipeline";
import { DEFAULT_COVER } from "@/lib/frontend/post";

const article = {
  type: "ARTICLE" as const, slug: "a", title: "文章標題", excerpt: "摘要", category: "分類", tags: ["標籤"], date: "2026/12/1",
  readingTime: "3 分鐘", author: { name: "" }, hero: "/api/files/cover", heroAlt: "封面", showHero: true, featured: false,
  showRawHtmlToc: false, seo: {} as never,
};
const detail = {
  related: [], discovery: { sidebar: null, stacked: null, grid: <p>探索面板</p> }, shareUrl: "https://example.com/a",
};
const inline = (html: string) => ({ strategy: "inline" as const, html, tocItems: [] });

it("文章有封面時分兩欄，沒有封面時單欄；文末列出接著看", async () => {
  const props = { ...detail, content: inline("<p>內文</p>") };
  const { container, rerender } = render(<V9Post {...props} post={article} related={[{ ...article, slug: "b", title: "下一篇" }]} />);
  expect(container.querySelector(".v9-post-head.has-cover")).not.toBeNull();
  expect(await screen.findByAltText("封面")).toBeVisible();
  expect(screen.getByRole("heading", { name: "接著看" })).toBeVisible();
  expect(screen.getByRole("link", { name: /下一篇/ })).toHaveAttribute("href", "/blog/b");
  rerender(<V9Post {...props} post={{ ...article, hero: DEFAULT_COVER }} />);
  expect(container.querySelector(".has-cover")).toBeNull();
  expect(container.querySelector(".v9-cover")).toBeNull();
  expect(screen.queryByRole("heading", { name: "接著看" })).toBeNull();
});

const normal = (html: string) => ({ ...prepareForRender(html, false), strategy: "inline" as const });
/** 一般模式實際儲存的格式：圖說放在圖片的 title，經公開頁同一條管線處理。 */
const chart = '<p><img src="/api/files/chart" alt="趨勢圖" title="每日曝光"></p>';
const caseProps = {
  ...detail,
  post: { ...article, type: "CASE" as const, hero: "/api/files/chart" },
  content: normal(`<p>開場</p><h2>第一段</h2><p>甲</p>${chart}<h2>第二段</h2><p>乙</p>`),
  caseStudy: {
    contactHref: "/contact",
    info: {
      industry: { name: "醫療", slug: "med" }, brandName: null, cover: { image: "/api/files/chart", alt: "" }, ownCover: false, period: "近三個月",
      metrics: [{ name: "曝光", value: "18 萬", period: "十月", basis: "" }],
    },
  },
};

it("案例依序顯示標題、成果數字、第一張圖、分段內文與資料期間", () => {
  const { container } = render(<V9Case {...caseProps} />);
  const text = container.textContent!;
  const order = ["醫療｜", "文章標題", "18 萬", "每日曝光", "開場", "第一段", "甲", "第二段", "乙", "資料期間：近三個月"].map((part) => text.indexOf(part));
  expect(order).not.toContain(-1);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(container.querySelector(".v9-case-figure img")).toHaveAttribute("alt", "趨勢圖");
  expect(container.querySelectorAll('img[src="/api/files/chart"]')).toHaveLength(1);
  expect(container.querySelectorAll(".v9-cs")).toHaveLength(2);
  expect(screen.getByRole("heading", { level: 2, name: "第一段" })).toHaveAttribute("id", caseProps.content.tocItems[0].id);
  expect(container.querySelector(".v9-page-head.is-pic")).toBeNull();
});

// 目錄在兩個標題以上才會出現
it("圖表段只有圖片時，標題併到圖表區並保留錨點", () => {
  const content = normal(`<h2>成長</h2>${chart}<h2>意義</h2><p>內容</p>`);
  const { container } = render(<V9Case {...caseProps} content={content} />);
  const heading = container.querySelector(".v9-case-figure h2")!;
  expect(heading).toHaveTextContent("成長");
  expect(heading.id).toBe(content.tocItems[0].id);
  expect(container.querySelector(".v9-case-figure figcaption")).toHaveTextContent("每日曝光");
  expect(container.querySelectorAll(".v9-cs")).toHaveLength(1);
});

it("編輯器保留原始碼裡替圖片寫的 title，圖說才存得下來", () => {
  const editor = new Editor({ extensions: [StarterKit, ImageResize], content: chart });
  expect(editor.getHTML()).toContain('title="每日曝光"');
  editor.destroy();
});

const tocItems = [{ id: "one", text: "第一段", level: 2 as const }, { id: "two", text: "第二段", level: 2 as const }];

it("案例與內容頁已依標題分段，不另外顯示目錄，標題錨點仍在", () => {
  const content = { ...inline('<h2 id="one">第一段</h2><p>甲</p>'), tocItems };
  const { container, rerender } = render(<V9Case {...caseProps} content={content} />);
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(container.querySelector("h2#one")).not.toBeNull();
  rerender(<V9ContentPage kind="about" title="關於我" content={content} showRawHtmlToc={false} />);
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(container.querySelector("h2#one")).not.toBeNull();
});

it.each([
  ["期間都相同時只在文末列一次", ["近三個月", "近三個月"], null, "近三個月", 0],
  ["與案例資料期間相同時也只列一次", ["近三個月", "近三個月"], "近三個月", "近三個月", 0],
  ["彼此不同時逐項顯示", ["十月", "十一月"], "近三個月", "近三個月", 2],
  ["與案例資料期間不同時兩者都保留", ["十月", "十月"], "近三個月", "近三個月", 2],
])("案例成果的統計期間：%s", (_, periods, casePeriod, footer, perMetric) => {
  const info = {
    ...caseProps.caseStudy.info, period: casePeriod,
    metrics: periods.map((period, index) => ({ name: `指標${index}`, value: "1", period, basis: "" })),
  };
  const { container } = render(<V9Case {...caseProps} caseStudy={{ ...caseProps.caseStudy, info }} />);
  expect(screen.queryAllByText(/^統計期間：/)).toHaveLength(perMetric);
  expect(container.querySelector(".v9-case-end")).toHaveTextContent(`資料期間：${footer}`);
});

const service = (id: string, name: string) => ({ id, name, summary: `${name}的說明`, items: ["項目"] });
const services = {
  title: "服務項目", intro: "先釐清問題", steps: [{ title: "聊聊", description: "" }],
  concerns: [{ text: "沒有人詢問", serviceId: "b", serviceName: "搜尋" }],
  services: [service("a", "策略"), service("b", "搜尋")],
};

it("服務頁：困擾連到對應服務，有圖的左右交錯，沒有圖的只有文字", async () => {
  const { container } = render(<V9Services page={services} contactOpen featuredCase={null}
    placements={{ "services-header": image, "service:a": { ...image, alt: "策略照片" } }} />);
  expect(screen.getByRole("link", { name: /沒有人詢問/ })).toHaveAttribute("href", "#service-b");
  expect(container.querySelector('[data-placement="services-header"]')).not.toBeNull();
  expect(await screen.findByAltText("策略照片")).toBeVisible();
  expect(container.querySelector("#service-a")).toHaveClass("is-pic");
  expect(container.querySelector("#service-b")).not.toHaveClass("is-pic");
  expect(container.querySelector("#service-b .v9-slot")).toBeNull();
  // 左右交錯由第二項起換邊
  expect(container.querySelector("#service-a")).not.toHaveClass("is-flip");
  expect(container.querySelector("#service-b")).toHaveClass("is-flip");
  expect(screen.getByRole("link", { name: "詢問這項服務：搜尋" })).toHaveAttribute("href", "/contact?service=b");
});

it("關於我：照片頁首、依標題分段、代表案例與案例列表連結；沒有照片時只有文字", async () => {
  const content = inline('<h2 id="work">我在做什麼</h2><p>內容</p><h2 id="how">方法</h2><p>內容</p>');
  const featuredCase = { href: "/cases/x", title: "案例標題", excerpt: "", image: null, imageAlt: "", info: null };
  const props = { kind: "about" as const, title: "關於我", content, showRawHtmlToc: false, excerpt: "摘要" };
  const { container, rerender } = render(<V9ContentPage {...props} portrait="/api/files/me" portraitAlt="人像" featuredCase={featuredCase} />);
  expect(await screen.findByAltText("人像")).toBeVisible();
  expect(container.querySelectorAll(".v9-cs")).toHaveLength(2);
  expect(screen.getByRole("heading", { name: "代表案例" })).toBeVisible();
  expect(screen.getByRole("link", { name: /案例標題/ })).toHaveAttribute("href", "/cases/x");
  expect(screen.getByRole("link", { name: "所有案例 →" })).toHaveAttribute("href", "/cases");
  rerender(<V9ContentPage {...props} hideTitle />);
  expect(screen.getByRole("heading", { level: 1, name: "關於我" })).toHaveClass("sr-only");
  expect(container.querySelector("img")).toBeNull();
  expect(screen.queryByRole("heading", { name: "代表案例" })).toBeNull();
  expect(screen.queryByRole("link", { name: "所有案例 →" })).toBeNull();
});

it("只有專用的案例封面才用照片頁首；沒有圖時省略圖表段", async () => {
  const { container } = render(<V9Case {...caseProps} content={inline("<p>只有文字</p>")}
    caseStudy={{ ...caseProps.caseStudy, info: {
      ...caseProps.caseStudy.info, cover: { image: "/api/files/own", alt: "案例現場" }, ownCover: true, period: null,
    } }} />);
  expect(container.querySelector(".v9-page-head.is-pic")).not.toBeNull();
  expect(await screen.findByAltText("案例現場")).toBeVisible();
  expect(container.querySelector(".v9-case-figure")).toBeNull();
  // 沒有案例資料期間時，文末列指標共同的期間
  expect(screen.getByText("資料期間：十月")).toBeVisible();
});
