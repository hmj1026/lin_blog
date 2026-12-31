import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import BlogPage from "@/app/(frontend)/blog/page";
import BlogPostPage from "@/app/(frontend)/blog/[slug]/page";
import CasesPage from "@/app/(frontend)/cases/page";
import CasePage from "@/app/(frontend)/cases/[slug]/page";
import CategoryPage from "@/app/(frontend)/category/[category]/page";
import LifePage from "@/app/(frontend)/life/page";
import LifeCategoryPage from "@/app/(frontend)/life/[category]/page";
import SearchPage from "@/app/(frontend)/search/page";
import TagPage from "@/app/(frontend)/tag/[tag]/page";
import { GET as feed } from "@/app/feed.xml/route";
import sitemap from "@/app/sitemap";
import { GET as listPosts } from "@/app/api/posts/route";
import { GET as getPost } from "@/app/api/posts/[id]/route";
import { GET as search } from "@/app/api/search/route";
import { generateMetadata } from "@/lib/frontend/post-metadata";
import { getEditorialHome } from "@/lib/server/storefront";
import { postDraftUseCases, postsUseCases } from "@/modules/posts";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";
import { toRenderableHomepage } from "@/modules/site-appearance/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("404"); },
  redirect: (path: string) => { throw new Error(`redirect:${path}`); },
}));
const previewing = vi.hoisted(() => ({ allowed: false }));
vi.mock("@/lib/server/draft-preview", () => ({ canPreviewDraft: async () => previewing.allowed, getPreviewLayout: async () => null }));
vi.mock("@/lib/auth", () => ({ getSession: async () => null }));

const db = createTestPrismaClient();
afterAll(() => db.$disconnect());

const SENTINEL = "未公開哨兵";
const SENTINEL_SLUG = "sentinel-slug";
const metric = { name: "觸及", value: "+804", period: "2026", basis: "後台", sourceNote: "", public: true };
const ids: Record<string, string> = {};

beforeAll(async () => {
  await truncateAll(db);
  const industry = await db.industry.create({ data: { slug: "medical", name: "醫療" } });
  const hidden = await db.industry.create({ data: { slug: SENTINEL_SLUG, name: SENTINEL } });
  const category = await db.category.create({ data: { slug: SENTINEL_SLUG, name: SENTINEL } });
  const tag = await db.tag.create({ data: { slug: SENTINEL_SLUG, name: SENTINEL } });
  // 公開內容所屬的分類與標籤，讓列表頁讀得到文章
  const open = await db.category.create({ data: { slug: "open", name: "公開分類" } });
  const life = await db.category.create({ data: { slug: "life-open", name: "生活分類", purpose: "LIFE" } });
  const openTag = await db.tag.create({ data: { slug: "open", name: "公開標籤" } });
  await postsUseCases.createPost({
    slug: "life", title: "公開 life", excerpt: "公開摘要", content: "<p>公開內文</p>", status: "PUBLISHED",
    publishedAt: new Date("2026-01-01T00:00:00Z"), categoryIds: [life.id],
  });
  for (const type of ["ARTICLE", "CASE"] as const) {
    const slug = type.toLowerCase();
    const { id } = await postsUseCases.createPost({
      slug, title: `公開 ${slug}`, excerpt: "公開摘要", content: "<p>公開內文</p>", type, status: "PUBLISHED",
      publishedAt: new Date("2026-01-01T00:00:00Z"), industryId: industry.id, metrics: [metric],
      categoryIds: [open.id], tagIds: [openTag.id],
    });
    ids[slug] = id;
    const { updatedAt } = await db.post.findUniqueOrThrow({ where: { id } });
    await postDraftUseCases.save(id, { revision: 0, publicRevision: updatedAt.getTime(), content: {
      slug: `${SENTINEL_SLUG}-${slug}`, title: SENTINEL, excerpt: SENTINEL, content: `<p>${SENTINEL}</p>`,
      coverImage: `/images/${SENTINEL_SLUG}.png`, coverImageAlt: SENTINEL, readingTime: SENTINEL,
      seoTitle: SENTINEL, seoDescription: SENTINEL, ogImage: `/images/${SENTINEL_SLUG}.png`,
      categoryIds: [category.id], tagIds: [tag.id], industryId: hidden.id,
      metrics: [{ ...metric, name: SENTINEL, value: SENTINEL }], brandName: SENTINEL, brandPublic: true,
    } }, "actor");
  }
});

beforeAll(async () => {
  // 生活文章另存一份變更，涵蓋生活列表與生活分類頁
  const { id, updatedAt } = await db.post.findUniqueOrThrow({ where: { slug: "life" } });
  await postDraftUseCases.save(id, { revision: 0, publicRevision: updatedAt.getTime(), content: {
    slug: `${SENTINEL_SLUG}-life`, title: SENTINEL, excerpt: SENTINEL, content: `<p>${SENTINEL}</p>`,
  } }, "actor");
});
afterEach(() => { previewing.allowed = false; });

/** 頁面回傳的元件樹；略過元件參照（含循環），只留傳入的資料。 */
const serialize = (value: unknown) => JSON.stringify(value, (key, item) => (key === "type" && typeof item === "object" ? undefined : item));

const params = (slug: string) => ({ params: Promise.resolve({ slug }) });
const byId = async (id: string) => (await getPost(new Request(`http://localhost/api/posts/${id}`), { params: Promise.resolve({ id }) })).text();
const searchFor = async (query: string) => (await search(new NextRequest(`http://localhost/api/search?q=${encodeURIComponent(query)}`))).json();

/** 名稱、讀取方式，以及必須出現的公開內容（確認真的有讀到文章）。 */
const reads: Array<[string, () => Promise<unknown>, string]> = [
  ["文章頁", () => BlogPostPage(params("article")), "公開 article"],
  ["案例頁", () => CasePage(params("case")), "公開 case"],
  ["文章總覽", () => BlogPage({ searchParams: Promise.resolve({}) }), "公開 article"],
  ["案例列表", () => CasesPage({}), "公開 case"],
  ["文章 metadata", () => generateMetadata(params("article")), "公開 article"],
  ["案例 metadata", () => generateMetadata(params("case")), "公開 case"],
  ["首頁", () => getEditorialHome(toRenderableHomepage(DEFAULT_HOMEPAGE)), "公開 article"],
  ["文章列表 API", async () => (await listPosts()).text(), "公開 article"],
  ["單篇文章 API", () => byId(ids.article!), "公開 article"],
  ["單篇案例 API", () => byId(ids.case!), "公開 case"],
  ["搜尋 API", () => searchFor("公開"), "公開 case"],
  ["分類頁", () => CategoryPage({ params: Promise.resolve({ category: "open" }) }), "公開 article"],
  ["標籤頁", () => TagPage({ params: Promise.resolve({ tag: "open" }) }), "公開 article"],
  ["生活列表", () => LifePage({ searchParams: Promise.resolve({}) }), "公開 life"],
  ["生活分類頁", () => LifeCategoryPage({ params: Promise.resolve({ category: "life-open" }), searchParams: Promise.resolve({}) }), "公開 life"],
  ["搜尋頁", () => SearchPage({ searchParams: Promise.resolve({ q: "公開" }) }), "公開 article"],
  ["RSS", async () => (await feed()).text(), "公開 article"],
  ["sitemap", () => sitemap(), "/cases/case"],
  ["匯出", () => postsUseCases.exportPosts({}), "公開 case"],
];

it.each(reads)("%s不含未發布的變更", async (_name, read, expected) => {
  const output = serialize(await read());
  expect(output).toContain(expected);
  expect(output).not.toContain(SENTINEL);
  expect(output).not.toContain(SENTINEL_SLUG);
});

it("以變更中的文字搜尋不到，以變更中的代稱也打不開", async () => {
  expect((await searchFor(SENTINEL)).data.items).toEqual([]);
  await expect(BlogPostPage(params(`${SENTINEL_SLUG}-article`))).rejects.toThrow("404");
});

it("變更加入的分類、標籤與生活分類頁讀不到這篇文章", async () => {
  expect(serialize(await CategoryPage({ params: Promise.resolve({ category: SENTINEL_SLUG }) }))).not.toContain("公開 article");
  expect(serialize(await TagPage({ params: Promise.resolve({ tag: SENTINEL_SLUG }) }))).not.toContain("公開 article");
});

it.each([
  ["文章", () => BlogPostPage(params("article"))],
  ["案例", () => CasePage(params("case"))],
])("只有可預覽的人在%s頁看到未發布的變更", async (_name, read) => {
  previewing.allowed = true;
  expect(serialize(await read())).toContain(SENTINEL);
  previewing.allowed = false;
  expect(serialize(await read())).not.toContain(SENTINEL);
});
