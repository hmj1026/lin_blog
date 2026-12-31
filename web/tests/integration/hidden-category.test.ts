import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Footer } from "@/components/layouts/classic/footer";
import { ClassicHome } from "@/components/layouts/classic/home";
import { Navbar } from "@/components/layouts/classic/navbar";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import BlogPage from "@/app/(frontend)/blog/page";
import CategoryPage from "@/app/(frontend)/category/[category]/page";
import { GET as getFeed } from "@/app/feed.xml/route";
import { GET as getCategories } from "@/app/api/categories/route";
import { toFrontendPost } from "@/lib/frontend/post";
import { getEditorialHome } from "@/lib/server/storefront";
import { proxy } from "@/proxy";
import { discoveryUseCases } from "@/modules/discovery";
import { postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: () => { throw new Error("REDIRECT"); },
}));

// 測試不在請求範圍內，沒有版型預覽可讀
vi.mock("@/lib/server/draft-preview", () => ({ getPreviewLayout: async () => null }));

// 只替換瀏覽器端元件：導覽項目照實輸出
vi.mock("@/components/layouts/classic/navbar-client", () => ({
  NavbarClient: ({ navItems }: { navItems: Array<{ label: string; href: string }> }) =>
    createElement("nav", null, navItems.map((item) => createElement("a", { key: item.href, href: item.href }, item.label))),
}));
vi.mock("@/components/newsletter-acquisition", () => ({ NewsletterAcquisition: () => null }));

const db = createTestPrismaClient();
let hiddenId = "";

beforeAll(async () => {
  await truncateAll(db);
  hiddenId = (await postsUseCases.createCategory({ slug: "about-me", name: "隱藏分類名", showInNav: true })).id;
  await postsUseCases.updateCategory(hiddenId, { slug: "secret", name: "隱藏分類名", showInNav: true, purpose: "HIDDEN" });
  await postsUseCases.createPost({
    slug: "only-hidden", title: "只屬隱藏分類", excerpt: "摘要", content: "內文", status: "PUBLISHED",
    publishedAt: new Date(Date.now() - 60_000), categoryIds: [hiddenId],
  });
});
afterAll(() => db.$disconnect());

const labels = (html: string) => html.includes("隱藏分類名");

describe("隱藏分類", () => {
  it("分類網址回應 404，舊代稱也不轉址", async () => {
    await expect(CategoryPage({ params: Promise.resolve({ category: "secret" }) })).rejects.toThrow("NOT_FOUND");
    const response = await proxy(new NextRequest("http://localhost/category/about-me"));
    expect(response.headers.get("location")).toBeNull();
  });

  it("不出現在公開分類清單與首頁主題", async () => {
    const { data } = await (await getCategories()).json();
    expect(data).toEqual([]);
    expect(await postsUseCases.listActiveCategories({ showInNav: true, visibleOnly: true })).toEqual([]);
    const home = await getEditorialHome();
    expect(home.sections.flatMap((section) => section.topics)).toEqual([]);
  });

  it.each([
    ["導覽列", async () => renderToStaticMarkup(await Navbar())],
    ["頁尾", async () => renderToStaticMarkup(await Footer())],
    ["首頁分類區塊", async () => renderToStaticMarkup(await ClassicHome())],
  ])("經典版%s不顯示隱藏分類", async (_name, render) => {
    const html = await render();
    // 首頁仍列出其中的文章，但分類名稱與分類連結都不出現
    expect(labels(html)).toBe(false);
    expect(html).not.toContain("/category/secret");
  });

  it("後台仍可選用", async () => {
    expect((await postsUseCases.listActiveCategories()).map(({ id }) => id)).toEqual([hiddenId]);
  });

  it("其中的文章仍可閱讀，出現在總覽、最新文章、搜尋與 RSS，但不顯示分類名稱", async () => {
    const readable = await postsUseCases.getReadablePostBySlug({ slug: "only-hidden", allowDraft: false });
    expect(toFrontendPost(readable!).category).toBe("未分類");

    const overview = renderToStaticMarkup(await BlogPage({ searchParams: Promise.resolve({}) }));
    expect(overview).toContain("只屬隱藏分類");
    expect(labels(overview)).toBe(false);

    const latest = await postsUseCases.listPublishedPosts({ purpose: "PROFESSIONAL" });
    expect(latest.map(({ slug }) => slug)).toEqual(["only-hidden"]);

    const found = await discoveryUseCases.searchPublicPosts({ query: "只屬" });
    expect(found.kind === "results" && found.items.map(({ slug, category }) => [slug, category])).toEqual([["only-hidden", null]]);

    const feed = await (await getFeed()).text();
    expect(feed).toContain("只屬隱藏分類");
    expect(labels(feed)).toBe(false);
  });
});
