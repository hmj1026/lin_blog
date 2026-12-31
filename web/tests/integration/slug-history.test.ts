import { execFileSync } from "node:child_process";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { proxy } from "@/proxy";
import { postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll, waitUntilBlocked } from "./helpers/db";
import { resolveTestDatabaseUrl } from "./helpers/test-database-url";
import { editPost } from "./helpers/edit-post";

const db = createTestPrismaClient();

beforeEach(() => truncateAll(db));
afterAll(() => db.$disconnect());

/** 以 proxy 開啟網址；有轉址時回傳解碼後的目的路徑與查詢字串，否則回傳 null。 */
async function redirectOf(path: string): Promise<string | null> {
  const response = await proxy(new NextRequest(`http://localhost${path}`));
  const location = response.headers.get("location");
  if (!location) return null;
  expect(response.status).toBe(301);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const url = new URL(location);
  return `${decodeURIComponent(url.pathname)}${url.search}`;
}

const body = (slug: string, extra: object = {}) => ({
  slug, title: "標題", excerpt: "摘要", content: "<p>內文</p>", status: "PUBLISHED" as const, ...extra,
});
const createPost = (slug: string, extra: object = {}) => postsUseCases.createPost(body(slug, extra));
const renamePost = (id: string, slug: string, extra: object = {}) => editPost(id, body(slug, extra));
const history = async () =>
  (await db.slugHistory.findMany({ orderBy: [{ resourceType: "asc" }, { slug: "asc" }] }))
    .map(({ resourceType, slug, resourceId }) => ({ resourceType, slug, resourceId }));
const open = (slug: string) => redirectOf(`/blog/${encodeURIComponent(slug)}`);

describe("舊代稱 migration", () => {
  it("可重複套用，且不改動既有資料", async () => {
    const category = await db.category.create({ data: { slug: "kept", name: "保留" } });
    await db.slugHistory.create({ data: { resourceType: "CATEGORY", slug: "older", resourceId: category.id } });
    for (const name of ["20261225010000_add_slug_history", "20261225010100_add_hidden_category_purpose"]) {
      execFileSync("node_modules/.bin/prisma", ["db", "execute", "--file", `prisma/migrations/${name}/migration.sql`], {
        env: { ...process.env, DATABASE_URL: resolveTestDatabaseUrl() },
      });
    }
    expect(await db.category.findUnique({ where: { id: category.id } })).toEqual(category);
    expect(await history()).toEqual([{ resourceType: "CATEGORY", slug: "older", resourceId: category.id }]);
    // 同步啟動兩次 Prisma CLI，主機忙碌時超過預設時限
  }, 60_000);
});

describe("同時操作同一篇文章", () => {
  it("改名尚未提交時新建取用舊代稱，之後不殘留舊紀錄", async () => {
    const { id } = await createPost("a");
    let created: Promise<unknown> | undefined;
    await db.$transaction(async (tx) => {
      // 改名交易的兩個寫入，停在提交前
      await tx.post.update({ where: { id }, data: { slug: "b" } });
      await tx.slugHistory.create({ data: { resourceType: "POST", slug: "a", resourceId: id } });
      created = createPost("a", { status: "DRAFT" });
      await waitUntilBlocked(tx);
    });
    await created;
    expect(await history()).toEqual([]);
  });

  it("兩個同時變更分類的更新不發生死結", async () => {
    const categories = await Promise.all(["x", "y"].map((slug) => postsUseCases.createCategory({ slug, name: slug })));
    const { id } = await createPost("a", { status: "DRAFT" });
    let results: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Post" WHERE "id" = ${id} FOR KEY SHARE`;
      results = Promise.allSettled(categories.map((category) => postsUseCases.updatePostWithVersion(id, body("a", { status: "DRAFT", categoryIds: [category.id] }))));
      await waitUntilBlocked(tx, 2);
    });
    expect((await results!).map((result) => (result.status === "rejected" ? String(result.reason) : "ok"))).toEqual(["ok", "ok"]);
  });
});

describe("文章代稱變更", () => {
  it("連續改名後，舊網址都直接轉到最新網址，查詢參數保留", async () => {
    const { id } = await createPost("甲");
    await renamePost(id, "乙");
    expect(await redirectOf(`/blog/${encodeURIComponent("甲")}?utm=a&utm=b`)).toBe("/blog/乙?utm=a&utm=b");
    await renamePost(id, "丙");
    expect(await open("甲")).toBe("/blog/丙");
    expect(await open("乙")).toBe("/blog/丙");
    expect(await open("丙")).toBeNull();
  });

  it("公開文章改成另一篇占用的代稱時整筆不寫入", async () => {
    const { id } = await createPost("a");
    await createPost("b", { title: "占用者" });
    const before = await db.post.findUniqueOrThrow({ where: { id } });

    await expect(renamePost(id, "b", { title: "新標題", content: "<p>新內文</p>" }))
      .rejects.toMatchObject({ status: 409, message: expect.stringContaining("占用者") });

    expect(await db.post.findUniqueOrThrow({ where: { id } })).toEqual(before);
    expect(await db.postVersion.count({ where: { postId: id } })).toBe(0);
    expect(await history()).toEqual([]);
    expect(await postsUseCases.getReadablePostBySlug({ slug: "a", allowDraft: false }))
      .toMatchObject({ title: "標題", content: "<p>內文</p>" });
  });

  it("改回原代稱後不轉址", async () => {
    const { id } = await createPost("a");
    await renamePost(id, "b");
    await renamePost(id, "a");
    expect(await open("a")).toBeNull();
    expect(await open("b")).toBe("/blog/a");
  });

  it("新文章取用舊代稱後，該網址屬於新文章", async () => {
    const { id } = await createPost("a");
    await renamePost(id, "b");
    expect(await open("a")).toBe("/blog/b");
    await createPost("a", { status: "DRAFT" });
    expect(await open("a")).toBeNull();
    expect(await history()).toEqual([]);
  });

  it("文章改為案例時，轉到案例網址", async () => {
    const { id } = await createPost("a");
    const industry = await db.industry.create({ data: { slug: "medical", name: "醫療服務" } });
    await renamePost(id, "b", { type: "CASE", industryId: industry.id });
    expect(await open("a")).toBe("/cases/b");
    expect(await redirectOf("/cases/a")).toBe("/cases/b");
  });

  it("不帶版本的更新也記錄", async () => {
    const { id } = await createPost("a");
    await editPost(id, body("b"));
    expect(await open("a")).toBe("/blog/b");
  });

  it.each([
    ["草稿", { status: "DRAFT" }],
    ["排程中", { status: "SCHEDULED" }],
    ["尚未到發布時間", { publishedAt: new Date(Date.now() + 86_400_000) }],
  ] as const)("目的文章是%s時不轉址", async (_name, extra) => {
    const { id } = await createPost("a");
    await renamePost(id, "b");
    await db.post.update({ where: { id }, data: extra });
    expect(await open("a")).toBeNull();
  });

  it("目的文章刪除後不轉址", async () => {
    const { id } = await createPost("a");
    await renamePost(id, "b");
    await postsUseCases.removePost(id);
    // 刪除由 route 讓快取失效，這裡直接呼叫同一個入口
    const { invalidateSlugRedirects } = await import("@/lib/slug-redirect-cache");
    invalidateSlugRedirects();
    expect(await open("a")).toBeNull();
  });

  it("匯入新增取用舊代稱時移除舊紀錄，覆寫不產生紀錄", async () => {
    const { id } = await createPost("a");
    await renamePost(id, "b");
    const imported = { title: "匯入", excerpt: "摘要", content: "內文", status: "PUBLISHED" };
    await postsUseCases.importPosts({ posts: [{ slug: "b", ...imported }], mode: "overwrite" });
    expect(await open("a")).toBe("/blog/b");
    await postsUseCases.importPosts({ posts: [{ slug: "a", ...imported }] });
    expect(await open("a")).toBeNull();
    expect(await history()).toEqual([]);
  });
});

const taxonomies = [
  {
    kind: "分類", resource: "CATEGORY" as const, path: "/category",
    create: postsUseCases.createCategory, update: postsUseCases.updateCategory, merge: postsUseCases.mergeCategory,
    undo: postsUseCases.undoCategoryMerge, restore: postsUseCases.restoreCategory, remove: postsUseCases.removeCategory,
  },
  {
    kind: "標籤", resource: "TAG" as const, path: "/tag",
    create: postsUseCases.createTag, update: postsUseCases.updateTag, merge: postsUseCases.mergeTag,
    undo: postsUseCases.undoTagMerge, restore: postsUseCases.restoreTag, remove: postsUseCases.removeTag,
  },
];

describe.each(taxonomies)("$kind代稱變更", ({ resource, path, create, update, merge, undo, restore, remove }) => {
  const make = async (slug: string) => (await create({ slug, name: `名稱-${slug}` })).id;
  const rename = (id: string, slug: string) => update(id, { slug, name: `名稱-${id}` });
  const at = (slug: string) => redirectOf(`${path}/${slug}`);

  it("連續改名、改回原名、新項目取用舊代稱", async () => {
    const id = await make("a");
    await rename(id, "b");
    await rename(id, "c");
    expect(await at("a")).toBe(`${path}/c`);
    expect(await at("b")).toBe(`${path}/c`);
    await rename(id, "a");
    expect(await at("a")).toBeNull();
    expect(await at("c")).toBe(`${path}/a`);
    await make("c");
    expect(await at("c")).toBeNull();
    expect((await history()).map(({ slug }) => slug)).toEqual(["b"]);
  });

  it("刪除後舊網址不轉址", async () => {
    const id = await make("a");
    await rename(id, "b");
    await remove(id);
    const { invalidateSlugRedirects } = await import("@/lib/slug-redirect-cache");
    invalidateSlugRedirects();
    expect(await at("a")).toBeNull();
  });

  it("還原變更紀錄改回原代稱也記錄", async () => {
    const id = await make("a");
    await rename(id, "b");
    await update(id, { slug: "a", name: "名稱-a" }, { actorId: null, kind: "RESTORE" });
    expect(await history()).toEqual([{ resourceType: resource, slug: "b", resourceId: id }]);
  });

  it("合併時舊代稱轉到目標，撤銷時還原", async () => {
    const source = await make("old");
    await rename(source, "source");
    const target = await make("target");
    await merge(source, target);
    expect(await at("old")).toBe(`${path}/target`);
    expect(await at("source")).toBe(`${path}/target`);
    await undo(source);
    expect(await history()).toEqual([{ resourceType: resource, slug: "old", resourceId: source }]);
    expect(await at("source")).toBeNull();
    expect(await at("old")).toBe(`${path}/source`);
  });

  it("只復原合併的來源時，來源更早的舊代稱回到來源", async () => {
    const source = await make("old");
    await rename(source, "source");
    const target = await make("target");
    await merge(source, target);
    await restore(source);
    expect(await history()).toEqual([{ resourceType: resource, slug: "old", resourceId: source }]);
    expect(await at("old")).toBe(`${path}/source`);
    expect(await at("source")).toBeNull();
  });

  it.each([["撤銷合併", undo], ["只復原來源", restore]])("%s不搬走目標在合併後自己的舊代稱", async (_name, recover) => {
    const source = await make("old");
    await rename(source, "src");
    const target = await make("t");
    await merge(source, target);
    await rename(target, "old");
    await rename(target, "final");
    await recover(source);
    expect(await history()).toContainEqual({ resourceType: resource, slug: "old", resourceId: target });
    expect(await at("old")).toBe(`${path}/final`);
  });

  it.each(["刪除", "合併"])("更新已%s的項目回 404，不改寫轉址", async (way) => {
    const source = await make("a");
    await rename(source, "b");
    const target = await make("target");
    if (way === "刪除") await remove(source);
    else await merge(source, target);
    const before = await history();
    await expect(rename(source, "c")).rejects.toMatchObject({ status: 404 });
    await expect(rename(source, "a")).rejects.toMatchObject({ status: 404 });
    expect(await history()).toEqual(before);
  });
});

it("流量報表用的文章清單只含公開文章，並附改名前的代稱", async () => {
  const post = await createPost("before");
  await renamePost(post.id, "after");
  await createPost("draft", { status: "DRAFT" });

  expect(await postsUseCases.listPublishedWithFormerSlugs()).toEqual([
    { id: post.id, type: "ARTICLE", slug: "after", title: "標題", formerSlugs: ["before"] },
  ]);
});
