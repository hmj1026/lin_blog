import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import BlogPage from "@/app/(frontend)/blog/page";
import CategoryPage from "@/app/(frontend)/category/[category]/page";
import { GET as getFeed } from "@/app/feed.xml/route";
import { proxy } from "@/proxy";
import { discoveryUseCases } from "@/modules/discovery";
import { postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const db = createTestPrismaClient();

// 測試不在請求範圍內，沒有版型預覽可讀
vi.mock("@/lib/server/draft-preview", () => ({ getPreviewLayout: async () => null }));

async function redirectOf(path: string): Promise<string | null> {
  const location = (await proxy(new NextRequest(`http://localhost${path}`))).headers.get("location");
  if (!location) return null;
  const url = new URL(location);
  return `${decodeURIComponent(url.pathname)}${url.search}`;
}

/** 建立已發布文章，序號越小越新。 */
async function publish(slug: string, order: number, categoryIds: string[]) {
  await postsUseCases.createPost({
    slug, title: `標題-${slug}`, excerpt: "摘要", content: "內文", status: "PUBLISHED",
    publishedAt: new Date(Date.now() - order * 60_000), categoryIds,
  });
}

beforeAll(async () => {
  await truncateAll(db);
  const work = await postsUseCases.createCategory({ slug: "work", name: "工作分類" });
  const life = await postsUseCases.createCategory({ slug: "daily", name: "日常分類" });
  await postsUseCases.updateCategory(life.id, { slug: "daily", name: "日常分類", purpose: "LIFE" });
  await publish("life-only", 1, [life.id]);
  await publish("both", 2, [work.id, life.id]);
  for (let index = 1; index <= 11; index++) await publish(`work-${index}`, 2 + index, [work.id]);
});
afterAll(() => db.$disconnect());

const overview = async (params: Record<string, string> = {}) =>
  renderToStaticMarkup(await BlogPage({ searchParams: Promise.resolve(params) }));

describe("文章總覽排除生活文章", () => {
  it("總數、分頁與雙用途文章", async () => {
    const first = await postsUseCases.listPublishedPostsPaginated({ page: 1, pageSize: 10, purpose: "PROFESSIONAL" });
    expect(first.pagination).toMatchObject({ total: 11, totalPages: 2 });
    const second = await postsUseCases.listPublishedPostsPaginated({ page: 2, pageSize: 10, purpose: "PROFESSIONAL" });
    expect(second.data.map(({ slug }) => slug)).toEqual(["work-11"]);

    const html = await overview();
    expect(html).toContain("標題-work-1<");
    expect(html).not.toContain("標題-life-only");
    expect(html).not.toContain("標題-both");
    expect(html).not.toContain("日常分類");
  });

  it("生活總覽含雙用途文章", async () => {
    const life = await postsUseCases.listPublishedPostsPaginated({ page: 1, pageSize: 10, purpose: "LIFE" });
    expect(life.data.map(({ slug }) => slug)).toEqual(["life-only", "both"]);
    const inCategory = await postsUseCases.listPublishedPostsPaginated({ page: 1, pageSize: 10, purpose: "LIFE", categorySlug: "daily" });
    expect(inCategory.pagination.total).toBe(2);
  });

  it("標籤以外的全站清單仍包含生活文章", async () => {
    const found = await discoveryUseCases.searchPublicPosts({ query: "life-only" });
    expect(found.kind === "results" && found.total).toBe(1);
    expect(await (await getFeed()).text()).toContain("標題-life-only");
  });
});

describe("文章總覽的標籤按鈕", () => {
  it("只列有公開專業文章的標籤", async () => {
    const attach = async (name: string, slug: string) =>
      db.tag.create({ data: { slug: name, name, posts: { connect: { slug } } } });
    await attach("tag-work", "work-1");
    await attach("tag-life", "life-only");
    await attach("tag-both", "both");
    await db.tag.create({ data: { slug: "tag-unused", name: "tag-unused" } });

    const html = await overview();
    expect(html).toContain("#tag-work");
    for (const name of ["tag-life", "tag-both", "tag-unused"]) expect(html).not.toContain(`#${name}`);
  });
});

describe("專業分類頁", () => {
  it("不列出雙用途文章", async () => {
    const html = renderToStaticMarkup(await CategoryPage({ params: Promise.resolve({ category: "work" }) }));
    expect(html).toContain("標題-work-1<");
    expect(html).not.toContain("標題-both");
  });
});

describe("生活分類的其他網址", () => {
  it.each([
    ["/category/daily", "/life/daily"],
    ["/blog?category=daily", "/life/daily"],
    [`/blog?category=${encodeURIComponent("日常分類")}&page=2`, "/life/daily?page=2"],
    ["/category/work", null],
    ["/blog?category=work", null],
    ["/life/daily", null],
  ])("%s 轉到 %s", async (from, to) => {
    expect(await redirectOf(from)).toBe(to);
  });

  it("改名後的舊網址一次轉到 /life，改回專業後轉到分類頁", async () => {
    const category = await db.category.findUniqueOrThrow({ where: { slug: "daily" } });
    await postsUseCases.updateCategory(category.id, { slug: "journal", name: "日常分類", purpose: "LIFE" });
    for (const path of ["/category/daily", "/life/daily", "/blog?category=daily"]) {
      expect(await redirectOf(path)).toBe("/life/journal");
    }
    await postsUseCases.updateCategory(category.id, { slug: "journal", name: "日常分類", purpose: "PROFESSIONAL" });
    expect(await redirectOf("/life/daily")).toBe("/category/journal");
    expect(await redirectOf("/blog?category=daily")).toBe("/blog?category=journal");
    expect(await redirectOf("/category/journal")).toBeNull();
  });
});
