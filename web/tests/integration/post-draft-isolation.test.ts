import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import BlogPage from "@/app/(frontend)/blog/page";
import BlogPostPage from "@/app/(frontend)/blog/[slug]/page";
import CasesPage from "@/app/(frontend)/cases/page";
import CasePage from "@/app/(frontend)/cases/[slug]/page";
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
vi.mock("@/lib/server/draft-preview", () => ({ canPreviewDraft: async () => false }));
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
  for (const type of ["ARTICLE", "CASE"] as const) {
    const slug = type.toLowerCase();
    const { id } = await postsUseCases.createPost({
      slug, title: `公開 ${slug}`, excerpt: "公開摘要", content: "<p>公開內文</p>", type, status: "PUBLISHED",
      publishedAt: new Date("2026-01-01T00:00:00Z"), industryId: industry.id, metrics: [metric],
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
  ["RSS", async () => (await feed()).text(), "公開 article"],
  ["sitemap", () => sitemap(), "/cases/case"],
  ["匯出", () => postsUseCases.exportPosts({}), "公開 case"],
];

it.each(reads)("%s不含未發布的變更", async (_name, read, expected) => {
  const output = JSON.stringify(await read());
  expect(output).toContain(expected);
  expect(output).not.toContain(SENTINEL);
  expect(output).not.toContain(SENTINEL_SLUG);
});

it("以變更中的文字搜尋不到，以變更中的代稱也打不開", async () => {
  expect((await searchFor(SENTINEL)).data.items).toEqual([]);
  await expect(BlogPostPage(params(`${SENTINEL_SLUG}-article`))).rejects.toThrow("404");
});
