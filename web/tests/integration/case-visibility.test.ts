import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import CasePage from "@/app/(frontend)/cases/[slug]/page";
import CasesPage from "@/app/(frontend)/cases/page";
import BlogPostPage from "@/app/(frontend)/blog/[slug]/page";
import sitemap from "@/app/sitemap";
import { GET as getPost } from "@/app/api/posts/[id]/route";
import { generateMetadata } from "@/lib/frontend/post-metadata";
import { getPublishedPages } from "@/lib/server/storefront";
import { invalidateSlugRedirects } from "@/lib/slug-redirect-cache";
import { discoveryPostsRepositoryPrisma as search } from "@/modules/discovery/infrastructure/prisma/discovery-posts.repository.prisma";
import { postsUseCases } from "@/modules/posts";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";
import { proxy } from "@/proxy";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { editPost } from "./helpers/edit-post";

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("404"); },
  redirect: (path: string) => { throw new Error(`redirect:${path}`); },
}));
vi.mock("@/lib/server/draft-preview", () => ({ canPreviewDraft: async () => false, getPreviewLayout: async () => null }));
vi.mock("@/lib/auth", () => ({ getSession: async () => null }));

const db = createTestPrismaClient();
afterAll(() => db.$disconnect());

const SECRETS = ["機密品牌乙", "機密指標丙", "來源備註甲"];
const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

let caseId: string;
async function seedCase() {
  const industry = await db.industry.create({ data: { slug: "medical", name: "醫療服務" } });
  const metric = { name: "觸及", value: "+804", period: "2026", basis: "後台", sourceNote: SECRETS[2], public: true };
  const { id } = await postsUseCases.createPost({
    slug: "demo", title: "公開案例", excerpt: "案例摘要", content: "<p>內文</p>", type: "CASE", status: "PUBLISHED",
    industryId: industry.id, metrics: [metric, { ...metric, name: SECRETS[1], public: false }], brandName: SECRETS[0],
  });
  caseId = id;
}

const setShowCases = async (showCases: boolean) => {
  await siteAppearanceUseCases.updateHomepage({ ...DEFAULT_HOMEPAGE, showCases });
  invalidateSlugRedirects();
};

async function redirectOf(path: string) {
  const response = await proxy(new NextRequest(`http://localhost${path}`));
  const location = response.headers.get("location");
  return location
    ? { status: response.status, cache: response.headers.get("cache-control"), to: `${new URL(location).pathname}${new URL(location).search}` }
    : null;
}

const sitemapPaths = async () => (await sitemap()).map(({ url }) => new URL(url).pathname);
const searchSlugs = async () => (await search.searchPublished({ query: "公開", page: 1, pageSize: 10 })).items.map(({ slug }) => slug);
const readApi = async () => (await getPost(new Request(`http://localhost/api/posts/${caseId}`), { params: Promise.resolve({ id: caseId }) })).status;

beforeEach(async () => {
  await truncateAll(db);
  invalidateSlugRedirects();
});

describe("案例頁開啟且有案例", () => {
  beforeEach(seedCase);

  it("導覽、網站地圖與搜尋列出案例", async () => {
    expect((await getPublishedPages()).cases).toBe(true);
    expect(await sitemapPaths()).toEqual(expect.arrayContaining(["/cases", "/cases/demo"]));
    expect(await searchSlugs()).toEqual(["demo"]);
    expect(await readApi()).toBe(200);
  });

  it("頁面資料與 metadata 不含未公開指標、來源備註與品牌名稱", async () => {
    const payload = JSON.stringify([
      await CasePage(params("demo")), await CasesPage({}), await generateMetadata(params("demo")),
    ]);

    expect(payload).toContain("+804");
    for (const secret of SECRETS) expect(payload).not.toContain(secret);
  });

  it("/portfolio 以不可快取的 301 轉到 /cases 並保留查詢參數", async () => {
    expect(await redirectOf("/portfolio?industry=medical&utm_source=a"))
      .toEqual({ status: 301, cache: "no-store", to: "/cases?industry=medical&utm_source=a" });
  });
});

describe("案例頁關閉", () => {
  beforeEach(async () => {
    await seedCase();
    await editPost(caseId, {
      slug: "renamed", title: "公開案例", excerpt: "案例摘要", content: "<p>內文</p>", type: "CASE", status: "PUBLISHED",
    });
    await setShowCases(false);
  });

  it("列表、內頁與文章網址都回應 404，metadata 不帶案例內容", async () => {
    await expect(CasesPage({})).rejects.toThrow("404");
    await expect(CasePage(params("renamed"))).rejects.toThrow("404");
    await expect(BlogPostPage(params("renamed"))).rejects.toThrow("404");
    expect(JSON.stringify(await generateMetadata(params("renamed")))).not.toContain("公開案例");
    expect(await readApi()).toBe(404);
  });

  it("導覽、網站地圖、搜尋與舊代稱轉址都不出現案例，/portfolio 不轉址", async () => {
    expect((await getPublishedPages()).cases).toBe(false);
    expect((await sitemapPaths()).filter((path) => path.startsWith("/cases"))).toEqual([]);
    expect(await searchSlugs()).toEqual([]);
    expect(await redirectOf("/cases/demo")).toBeNull();
    expect(await redirectOf("/portfolio")).toBeNull();
  });

  it("重新開啟後恢復顯示，資料不變", async () => {
    await setShowCases(true);

    expect(await searchSlugs()).toEqual(["renamed"]);
    expect((await db.post.findUniqueOrThrow({ where: { id: caseId } })).metrics).toHaveLength(2);
    expect(await redirectOf("/cases/demo")).toMatchObject({ to: "/cases/renamed" });
  });
});

describe("案例頁開啟但沒有案例", () => {
  it("列表可開啟，導覽與網站地圖不列出", async () => {
    await expect(CasesPage({})).resolves.toBeTruthy();
    expect((await getPublishedPages()).cases).toBe(false);
    expect(await sitemapPaths()).not.toContain("/cases");
  });
});

describe("文章總覽的標籤", () => {
  it("只用於案例、草稿、排程或已刪除文章的標籤不列出，後台仍可選用", async () => {
    const tags = ["公開", "案例", "草稿", "排程", "刪除"];
    for (const [index, name] of tags.entries()) {
      await db.post.create({ data: {
        slug: `p${index}`, title: name, excerpt: "摘要", content: "內文",
        type: name === "案例" ? "CASE" : "ARTICLE",
        status: name === "草稿" ? "DRAFT" : name === "排程" ? "SCHEDULED" : "PUBLISHED",
        deletedAt: name === "刪除" ? new Date() : null,
        tags: { create: { slug: `t${index}`, name } },
      } });
    }

    expect((await postsUseCases.listActiveTags({ professionalOnly: true })).map(({ name }) => name)).toEqual(["公開"]);
    expect(await postsUseCases.listActiveTags()).toHaveLength(tags.length);
  });
});
