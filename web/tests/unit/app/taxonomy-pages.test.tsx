import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CategoryPage, {
  generateMetadata as categoryMetadata,
  generateStaticParams as categoryParams,
} from "@/app/(frontend)/category/[category]/page";
import TagPage, {
  generateMetadata as tagMetadata,
  generateStaticParams as tagParams,
} from "@/app/(frontend)/tag/[tag]/page";

const mocks = vi.hoisted(() => ({ getSettings: vi.fn() }));

vi.mock("@/lib/server-queries", () => ({
  postsQueries: {
    getCategoryBySlug: vi.fn(async () => ({ slug: "tech", name: "科技趨勢" })),
    findTagsBySlugOrName: vi.fn(async () => [{ slug: "react", name: "前端框架", deletedAt: null }]),
    listPublishedPosts: vi.fn(async () => []),
  },
  siteSettingsQueries: { getDefault: mocks.getSettings },
}));

describe("分類與標籤頁的 ISR 契約", () => {
  // 區塊寫法：回傳 mock 會被 Vitest 當成清理函式呼叫
  beforeEach(() => {
    mocks.getSettings.mockReset();
  });

  it.each([
    ["分類頁", categoryParams],
    ["標籤頁", tagParams],
  ])("%s 不在 build 預先產生任何網址", async (_name, generateStaticParams) => {
    expect(await generateStaticParams()).toEqual([]);
  });

  it.each([
    ["分類頁", () => CategoryPage({ params: Promise.resolve({ category: "tech" }) })],
    ["標籤頁", () => TagPage({ params: Promise.resolve({ tag: "react" }) })],
  ])("%s 的設定讀取失敗時拋錯，不快取回退內容", async (_name, renderPage) => {
    mocks.getSettings.mockRejectedValue(new Error("db down"));

    await expect(renderPage()).rejects.toThrow("db down");
  });
});

describe("分類與標籤頁的名稱", () => {
  const category = { params: Promise.resolve({ category: "tech" }) };
  const tag = { params: Promise.resolve({ tag: "react" }) };

  beforeEach(() => {
    mocks.getSettings.mockReset();
  });

  it.each([
    ["分類頁", () => CategoryPage(category), () => categoryMetadata(category), "科技趨勢"],
    ["標籤頁", () => TagPage(tag), () => tagMetadata(tag), "#前端框架"],
  ])("%s 的標題顯示名稱而不是代稱", async (_name, renderPage, metadata, title) => {
    render(await renderPage());

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(title);
    expect(await metadata()).toEqual({ title });
  });
});
