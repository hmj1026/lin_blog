import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PostCard } from "@/components/post-card";
import { SearchResultCard } from "@/components/discovery/search-result-card";
import { EditorialHome } from "@/components/layouts/editorial/home";
import { toFrontendPost, toPostTile } from "@/lib/frontend/post";
import { toPublicPostSummary } from "@/modules/discovery/application/dto";
import { toPostSourceRecord } from "@/modules/discovery/infrastructure/prisma/mappers";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";

vi.mock("next/image", () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) => <span className={className} data-testid="image" data-src={src} data-alt={alt} />,
}));

const record = (patch: { coverImage?: string | null; coverImageAlt?: string | null } = {}) => ({
  id: "1", type: "ARTICLE" as const, slug: "p", title: "文章標題", excerpt: "摘要", content: "<p>內文</p>",
  coverImage: "/images/a.png" as string | null, coverImageAlt: "山景" as string | null,
  readingTime: null, featured: false, allowRawHtml: false, showRawHtmlToc: false, status: "PUBLISHED" as const,
  publishedAt: new Date(0), createdAt: new Date(0), updatedAt: new Date(0), deletedAt: null,
  seoTitle: null, seoDescription: null, ogImage: null, author: null, categories: [], tags: [],
  ...patch,
});
const imageAlt = () => screen.getByTestId("image").getAttribute("data-alt");

describe("公開頁的封面替代文字", () => {
  it.each([
    ["有填寫", {}, "山景"],
    ["留空", { coverImageAlt: null }, "文章標題"],
    ["只有空白", { coverImageAlt: "  " }, "文章標題"],
    ["沒有封面而使用預設圖", { coverImage: null }, "文章標題"],
  ])("文章頁與列表卡片：%s", (_name, patch, expected) => {
    expect(toFrontendPost(record(patch)).heroAlt).toBe(expected);
    render(<PostCard post={toFrontendPost(record(patch))} />);
    expect(imageAlt()).toBe(expected);
  });

  it.each([["山景", "山景"], [null, "文章標題"]])("搜尋結果卡片：%j", (coverImageAlt, expected) => {
    const summary = toPublicPostSummary(toPostSourceRecord(record({ coverImageAlt })));

    render(<SearchResultCard post={summary} />);
    expect(screen.getByTestId("image")).toHaveClass("object-contain");
    expect(screen.getByTestId("image").parentElement).toHaveClass("aspect-square");

    expect(imageAlt()).toBe(expected);
  });

  // 編輯風小卡的連結內已有標題，留空時圖片不重複朗讀
  it.each([["山景", "山景"], [null, ""]])("編輯風首頁小卡：%j", (coverImageAlt, expected) => {
    const featured = DEFAULT_HOMEPAGE.sections.find((section) => section.key === "featured")!;

    render(<EditorialHome siteName="站" sections={[{ ...featured, links: [], topics: [], posts: [toPostTile(record({ coverImageAlt }))] }]} />);

    expect(imageAlt()).toBe(expected);
    expect(screen.getByRole("heading", { name: "文章標題" })).toBeInTheDocument();
  });
});
