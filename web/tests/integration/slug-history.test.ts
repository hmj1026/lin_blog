import { execFileSync } from "node:child_process";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { proxy } from "@/proxy";
import { postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { resolveTestDatabaseUrl } from "./helpers/test-database-url";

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
const renamePost = (id: string, slug: string, extra: object = {}) => postsUseCases.updatePostWithVersion(id, body(slug, extra));
const history = async () =>
  (await db.slugHistory.findMany({ orderBy: [{ resourceType: "asc" }, { slug: "asc" }] }))
    .map(({ resourceType, slug, resourceId }) => ({ resourceType, slug, resourceId }));
const open = (slug: string) => redirectOf(`/blog/${encodeURIComponent(slug)}`);

describe("舊代稱 migration", () => {
  it("可重複套用，且不改動既有資料", async () => {
    const category = await db.category.create({ data: { slug: "kept", name: "保留" } });
    await db.slugHistory.create({ data: { resourceType: "CATEGORY", slug: "older", resourceId: category.id } });
    for (const name of ["20261225010000_add_slug_history", "20261225010100_add_hidden_category_purpose"]) {
      execFileSync("node_modules/.bin/prisma", ["db", "execute", "--url", resolveTestDatabaseUrl(), "--file", `prisma/migrations/${name}/migration.sql`]);
    }
    expect(await db.category.findUnique({ where: { id: category.id } })).toEqual(category);
    expect(await history()).toEqual([{ resourceType: "CATEGORY", slug: "older", resourceId: category.id }]);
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
    await renamePost(id, "b", { type: "CASE" });
    expect(await open("a")).toBe("/cases/b");
    expect(await redirectOf("/cases/a")).toBe("/cases/b");
  });

  it("不帶版本的更新也記錄", async () => {
    const { id } = await createPost("a");
    await postsUseCases.updatePost(id, body("b"));
    expect(await open("a")).toBe("/blog/b");
  });

  it.each([
    ["草稿", { status: "DRAFT" }],
    ["排程中", { status: "SCHEDULED" }],
    ["尚未到發布時間", { publishedAt: new Date(Date.now() + 86_400_000) }],
  ])("目的文章是%s時不轉址", async (_name, extra) => {
    const { id } = await createPost("a");
    await renamePost(id, "b", extra);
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

  it("只復原合併的來源時，來源代稱不再記錄為轉址", async () => {
    const source = await make("source");
    const target = await make("target");
    await merge(source, target);
    await restore(source);
    expect(await history()).toEqual([]);
  });
});
