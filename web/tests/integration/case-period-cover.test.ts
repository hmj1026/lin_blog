import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import CasesPage from "@/app/(frontend)/cases/page";
import CasePage from "@/app/(frontend)/cases/[slug]/page";
import sitemap from "@/app/sitemap";
import { GET as feed } from "@/app/feed.xml/route";
import { GET as getPost } from "@/app/api/posts/[id]/route";
import { GET as listPosts } from "@/app/api/posts/route";
import { GET as search } from "@/app/api/search/route";
import { generateMetadata } from "@/lib/frontend/post-metadata";
import { GET as exportPosts } from "@/app/api/posts/export/route";
import { unpackZip } from "@/lib/posts/markdown-archive";
import { mediaReferenceRepositoryPrisma as media } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";
import { postDraftUseCases, postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { editPost } from "./helpers/edit-post";

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("404"); }, redirect: (path: string) => { throw new Error(path); } }));
vi.mock("@/lib/server/draft-preview", () => ({ canPreviewDraft: async () => false, getPreviewLayout: async () => null }));
vi.mock("@/lib/auth", () => ({ getSession: async () => null }));
const allowed = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/api-utils", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api-utils")>();
  return { ...original, requirePermission: async (permission: never) => (allowed.value ? null : original.requirePermission(permission)) };
});

const db = createTestPrismaClient();
afterAll(() => db.$disconnect());

const metric = { name: "觸及", value: "+804", period: "", basis: "", sourceNote: "機密備註", public: true };
let industryId: string;
beforeEach(async () => {
  allowed.value = false;
  await truncateAll(db);
  industryId = (await db.industry.create({ data: { id: "cindustry0001", slug: "medical", name: "醫療服務" } })).id;
});

const input = (patch: Record<string, unknown> = {}) => ({
  slug: "demo", title: "正式案例", excerpt: "摘要", content: '<p>內文</p><img src="/images/inline.png" alt="內文圖">', type: "CASE" as const,
  status: "PUBLISHED" as const, industryId, metrics: [metric], casePeriod: "2026 上半年", brandName: "機密品牌", ...patch,
});
const stored = () => db.post.findUniqueOrThrow({ where: { slug: "demo" } });
const createUpload = async () => {
  const { id } = await db.upload.create({ data: { originalName: "a.png", storageKey: crypto.randomUUID(), mimeType: "image/png", size: 1 } });
  return { id, src: `/api/files/${id}` };
};
const listed = async () => (await postsUseCases.listPublishedPostsPaginated({ page: 1, pageSize: 10, type: "CASE" })).data[0]!.caseInfo;
const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

describe("公開讀取", () => {
  it("升級前的指標與期間照常顯示", async () => {
    const legacy = ["第一季", "第二季", "第三季"].map((period) => ({ ...metric, period, basis: "後台" }));
    await postsUseCases.createPost(input({ metrics: legacy, casePeriod: undefined }));
    expect((await stored()).casePeriod).toBeNull();
    expect((await listed())?.metrics.map(({ period, basis }) => [period, basis])).toEqual([["第一季", "後台"], ["第二季", "後台"], ["第三季", "後台"]]);
  });

  it("所有公開輸出都不含來源備註、未公開指標、品牌名稱與沒有公開指標時的期間", async () => {
    const { id } = await postsUseCases.createPost(input({ metrics: [{ ...metric, name: "機密指標", public: false }], casePeriod: "機密期間" }));
    const outputs = [
      await CasesPage({}), await CasePage(params("demo")), await generateMetadata(params("demo")), await sitemap(),
      await (await feed()).text(), await (await listPosts()).text(),
      await (await getPost(new Request("http://localhost"), { params: Promise.resolve({ id }) })).text(),
      await (await search(new NextRequest(`http://localhost/api/search?q=${encodeURIComponent("正式")}`))).text(),
    ];
    const payload = JSON.stringify(outputs);
    expect(payload).toContain("正式案例");
    expect(payload).not.toMatch(/機密|sourceNote|casePeriod|caseCoverImage/);
  });

  it("列表、內頁、搜尋與分享縮圖依序使用案例封面、文章封面與內文第一張圖", async () => {
    const { id } = await postsUseCases.createPost(input({ coverImage: "/images/post.png", caseCoverImage: "/images/case.png", caseCoverImageAlt: "案例圖" }));
    const expectCover = async (image: string | null, alt = "") => {
      expect((await listed())?.cover).toEqual(image && { image, alt });
      expect((await postsUseCases.getPostBySlug("demo"))?.caseInfo?.cover).toEqual(image && { image, alt });
      const found = await (await search(new NextRequest(`http://localhost/api/search?q=${encodeURIComponent("正式")}`))).json();
      expect(JSON.stringify(found)).toContain(JSON.stringify({ coverImage: image }).slice(1, -1));
      const metadata = JSON.stringify(await generateMetadata(params("demo")));
      expect(metadata).toContain(image ?? "og-default.jpg");
    };
    await expectCover("/images/case.png", "案例圖");
    await db.post.update({ where: { id }, data: { caseCoverImage: null } });
    await expectCover("/images/post.png");
    await db.post.update({ where: { id }, data: { coverImage: null } });
    await expectCover("/images/inline.png", "內文圖");
    await db.post.update({ where: { id }, data: { content: "<p>文字</p>" } });
    await expectCover(null);
  });
});

describe("版本與未發布的變更", () => {
  const cover = { caseCoverImage: "/images/case.png", caseCoverImageAlt: "案例圖" };

  it("變更發布前不公開，發布後更新並保存原本的版本", async () => {
    const { id } = await postsUseCases.createPost(input());
    const { updatedAt } = await stored();
    const { revision } = await postDraftUseCases.save(id, { revision: 0, publicRevision: updatedAt.getTime(), content: { ...input({ ...cover, casePeriod: "全年" }), status: undefined } }, null);
    expect(await stored()).toMatchObject({ casePeriod: "2026 上半年", caseCoverImage: null });
    expect((await postDraftUseCases.preview("demo"))?.caseInfo).toMatchObject({ cover: { image: "/images/case.png" }, metrics: [{ period: "全年" }] });

    const { changedFields } = await postDraftUseCases.publish(id, { revision }, null);
    expect(changedFields).toEqual(["casePeriod", "caseCoverImage", "caseCoverImageAlt"]);
    expect(await stored()).toMatchObject({ ...cover, casePeriod: "全年" });
    expect((await db.postVersion.findFirstOrThrow({ where: { postId: id } })).snapshot).toMatchObject({ casePeriod: "2026 上半年", caseCoverImage: null });
  });

  it("變更省略期間與封面時沿用公開內容，發布後不會清空", async () => {
    const { id } = await postsUseCases.createPost(input(cover));
    const { updatedAt } = await stored();
    const { revision } = await postDraftUseCases.save(id, { revision: 0, publicRevision: updatedAt.getTime(), content: { slug: "demo", title: "只改標題", excerpt: "摘要", content: "<p>內文</p>", type: "CASE" } }, null);
    await postDraftUseCases.publish(id, { revision }, null);
    expect(await stored()).toMatchObject({ ...cover, title: "只改標題", casePeriod: "2026 上半年" });
  });

  it.each(["DRAFT", "PUBLISHED"] as const)("%s 還原期間與封面；期間不同的指標不重新公開", async (status) => {
    const { id } = await postsUseCases.createPost(input({ ...cover, status }));
    await editPost(id, input({ status, casePeriod: "全年", caseCoverImage: null, caseCoverImageAlt: null }));
    const version = await db.postVersion.findFirstOrThrow({ where: { postId: id } });
    if (status === "DRAFT") await postsUseCases.restorePostVersion(id, version.id);
    else await postDraftUseCases.restoreVersion(id, version.id, { draftRevision: 0 }, null);
    const content = status === "DRAFT" ? await stored() : (await postDraftUseCases.get(id))!.content;
    expect(content).toMatchObject({ ...cover, casePeriod: "2026 上半年", metrics: [{ ...metric, public: false }] });
  });

  it("升級前的版本沒有期間與封面：封面保留目前的，指標用自己的期間", async () => {
    const { id } = await postsUseCases.createPost(input({ ...cover, status: "DRAFT" }));
    const { metrics: _metrics, casePeriod: _period, ...rest } = input();
    const version = await db.postVersion.create({ data: { postId: id, title: rest.title, excerpt: "摘要", content: rest.content, snapshot: {
      slug: "demo", coverImage: null, readingTime: null, featured: false, seoTitle: null, seoDescription: null, ogImage: null, categories: [], tags: [],
      metrics: [{ ...metric, period: "2026 上半年" }],
    } } });
    await postsUseCases.restorePostVersion(id, version.id);
    expect(await stored()).toMatchObject({ ...cover, casePeriod: null, metrics: [{ ...metric, period: "2026 上半年", public: true }] });
  });
});

describe("匯出與匯入", () => {
  it.each(["json", "markdown"])("%s 匯出再匯入後不變，沒有值時也能清空", async (format) => {
    allowed.value = true;
    const read = async () => {
      const response = await exportPosts(new NextRequest(`http://localhost/api/posts/export?format=${format}`));
      return format === "json" ? response.json() : unpackZip(await response.arrayBuffer());
    };
    const cover = { casePeriod: "2026 上半年", caseCoverImage: "/images/case.png", caseCoverImageAlt: "案例圖" };
    const { id } = await postsUseCases.createPost(input({ status: "DRAFT", casePeriod: null }));
    const empty = await read();
    await editPost(id, input({ status: "DRAFT", ...cover }));
    const filled = await read();

    expect(await postsUseCases.importPosts({ posts: empty, mode: "overwrite" })).toMatchObject({ updated: 1, errors: [] });
    expect(await stored()).toMatchObject({ casePeriod: null, caseCoverImage: null, caseCoverImageAlt: null });
    expect(await postsUseCases.importPosts({ posts: filled, mode: "overwrite" })).toMatchObject({ updated: 1, errors: [] });
    expect(await stored()).toMatchObject(cover);
  });

  it("舊匯出檔沒有新欄位時保留封面；換了封面卻沒有替代文字時清空文字", async () => {
    await postsUseCases.createPost(input({ status: "DRAFT", caseCoverImage: "/images/case.png", caseCoverImageAlt: "案例圖" }));
    const legacy = { slug: "demo", title: "匯入", excerpt: "摘要", content: "內文", type: "CASE", status: "DRAFT" };
    await postsUseCases.importPosts({ posts: [legacy], mode: "overwrite" });
    expect(await stored()).toMatchObject({ casePeriod: "2026 上半年", caseCoverImage: "/images/case.png", caseCoverImageAlt: "案例圖" });
    await postsUseCases.importPosts({ posts: [{ ...legacy, caseCoverImage: "/images/new.png" }], mode: "overwrite" });
    expect(await stored()).toMatchObject({ caseCoverImage: "/images/new.png", caseCoverImageAlt: null });
  });
});

describe("封面圖片的使用位置", () => {
  it("公開內容、垃圾桶、未發布的變更與版本都會擋下刪除並列出位置", async () => {
    const [current, pending, old] = [await createUpload(), await createUpload(), await createUpload()];
    const { id } = await postsUseCases.createPost(input({ caseCoverImage: old.src }));
    await editPost(id, input({ caseCoverImage: current.src }));
    const { updatedAt } = await stored();
    await postDraftUseCases.save(id, { revision: 0, publicRevision: updatedAt.getTime(), content: { ...input({ caseCoverImage: pending.src }), status: undefined } }, null);
    const labels = async (uploadId: string) => {
      const result = await media.softDeleteUploadIfUnreferenced(uploadId);
      return !result.ok && result.reason === "referenced" ? result.references.map(({ label }) => label) : result;
    };
    expect(await labels(current.id)).toEqual(["案例封面：正式案例"]);
    expect(await labels(pending.id)).toEqual(["未發布的變更案例封面：正式案例"]);
    expect(await labels(old.id)).toEqual(["變更紀錄的案例封面：正式案例"]);
    await postsUseCases.removePost(id);
    expect(await labels(current.id)).toEqual(["案例封面：正式案例"]);
    expect(await labels(old.id)).toEqual(["變更紀錄的案例封面：正式案例"]);
  });

  it("引用已刪除的圖片時拒絕儲存", async () => {
    const { id, src } = await createUpload();
    await db.upload.update({ where: { id }, data: { deletedAt: new Date() } });
    await expect(postsUseCases.createPost(input({ caseCoverImage: src }))).rejects.toMatchObject({ code: "MEDIA_DELETED" });
  });
});
