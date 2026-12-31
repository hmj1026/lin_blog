import type { Prisma } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { mediaReferenceRepositoryPrisma } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";
import { postDraftUseCases, postsUseCases } from "@/modules/posts";
import { proxy } from "@/proxy";
import { createTestPrismaClient, truncateAll, waitUntilBlocked } from "./helpers/db";

const db = createTestPrismaClient();
beforeEach(() => truncateAll(db));
afterAll(() => db.$disconnect());

const past = new Date("2026-01-01T00:00:00Z");
const original = { slug: "post", title: "公開標題", excerpt: "公開摘要", content: "<p>公開內文</p>" };
const changed = { slug: "post", title: "新標題", excerpt: "新摘要", content: "<p>新內文</p>" };
const metric = { name: "觸及", value: "+804", period: "2026", basis: "後台", sourceNote: "", public: true };

const publishPost = async (extra: object = {}) =>
  (await postsUseCases.createPost({ ...original, status: "PUBLISHED", publishedAt: past, ...extra })).id;
/** 首次儲存必須帶公開版本；未指定時以目前的公開內容為準，如同剛開啟編輯頁。 */
async function save(id: string, content: object = {}, revision = 0, publicRevision?: number) {
  const loaded = revision ? undefined : (await db.post.findUnique({ where: { id } }))?.updatedAt.getTime() ?? 0;
  return postDraftUseCases.save(id, { content: { ...changed, ...content }, revision, publicRevision: publicRevision ?? loaded }, "actor");
}
const publish = (id: string, revision: number, confirm?: number) => postDraftUseCases.publish(id, { revision, confirm }, null);
/** 匯入覆寫仍直接更新公開內容。 */
const overwriteByImport = (title: string) => postsUseCases.importPosts({
  posts: [{ ...original, title, status: "PUBLISHED", publishedAt: past.toISOString() }], mode: "overwrite",
});
const stored = (id: string) =>
  db.post.findUniqueOrThrow({ where: { id }, include: { categories: { orderBy: { slug: "asc" } }, tags: { orderBy: { slug: "asc" } } } });
const versions = (id: string) => db.postVersion.findMany({ where: { postId: id } });
const category = async (slug: string) => (await db.category.create({ data: { slug, name: `分類 ${slug}` } })).id;
const tag = async (slug: string) => (await db.tag.create({ data: { slug, name: `標籤 ${slug}` } })).id;
const createUpload = async (deletedAt: Date | null = null) =>
  (await db.upload.create({ data: { originalName: "a.png", storageKey: "a.png", mimeType: "image/png", size: 1, deletedAt } })).id;

async function createEditor() {
  const role = await db.role.create({ data: { key: "editor", name: "編輯" } });
  return db.user.create({ data: { email: "e@example.com", name: "小編", password: "x", roleId: role.id } });
}

/** 先占住文章，確認所有操作都已走到鎖前才放行。 */
async function overlap<T>(ids: string[], ...operations: Array<() => Promise<T>>) {
  let pending: Promise<PromiseSettledResult<T>[]> | undefined;
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Post" WHERE "id" = ANY(${ids}::text[]) FOR UPDATE`;
    pending = Promise.allSettled(operations.map((operation) => operation()));
    await waitUntilBlocked(tx, operations.length);
  });
  return pending!;
}

describe("儲存", () => {
  it("公開內容、更新時間與版本都不變，變更可讀回並顯示編輯者", async () => {
    const user = await createEditor();
    const id = await publishPost();
    const before = await stored(id);

    await postDraftUseCases.save(id, { content: changed, revision: 0, publicRevision: before.updatedAt.getTime() }, user.id);

    expect(await stored(id)).toEqual(before);
    expect(await versions(id)).toHaveLength(0);
    expect(await postDraftUseCases.get(id)).toMatchObject({ content: changed, editorName: "小編", basePublicUpdatedAt: before.updatedAt });
  });

  it("首次儲存沒有帶公開版本時拒絕，避免略過覆蓋確認", async () => {
    const id = await publishPost();
    await expect(postDraftUseCases.save(id, { content: changed, revision: 0 }, "actor")).rejects.toThrow("公開版本");
    expect(await db.postDraft.count()).toBe(0);
  });

  it("省略的欄位先沿用公開內容，之後沿用變更中的內容", async () => {
    const [categoryId, tagId] = [await category("a"), await tag("a")];
    const id = await publishPost({ readingTime: "3 分鐘", seoTitle: "SEO", categoryIds: [categoryId], tagIds: [tagId] });
    const first = await save(id, { coverImageAlt: "新替代文字" });
    expect(first.content).toMatchObject({ readingTime: "3 分鐘", seoTitle: "SEO", publishedAt: past, categoryIds: [categoryId], tagIds: [tagId] });

    expect((await save(id, { seoTitle: null }, first.revision)).content).toMatchObject({ coverImageAlt: "新替代文字", seoTitle: null });
  });

  it("尚未填完可以儲存，發布時拒絕並指出欄位，兩邊都不變", async () => {
    const id = await publishPost();
    const before = await stored(id);
    const { revision } = await save(id, { slug: "", title: "", excerpt: "", content: "" });

    await expect(publish(id, revision)).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/標題.*代稱.*內容/) });
    const filled = await save(id, { excerpt: "" }, revision);
    await expect(publish(id, filled.revision)).rejects.toMatchObject({ status: 400, message: expect.stringContaining("摘要") });

    expect(await stored(id)).toEqual(before);
    expect(await versions(id)).toHaveLength(0);
    expect(await postDraftUseCases.get(id)).toMatchObject({ revision: filled.revision });
  });

  it("原始 HTML 儲存時就移除指令碼", async () => {
    const id = await publishPost();
    const { content } = await save(id, { allowRawHtml: true, content: '<p class="a">好</p><script>alert(1)</script>' });
    expect(content.content).toBe('<p class="a">好</p>');
  });

  it("狀態、精選與作者不屬於變更，帶入時忽略", async () => {
    const id = await publishPost();
    const { revision } = await save(id, { status: "DRAFT", featured: true, authorId: "cunknownauthor" });
    await publish(id, revision);
    expect(await stored(id)).toMatchObject({ status: "PUBLISHED", featured: false, authorId: null });
  });

  it("發布時間在未來時拒絕，並說明排程只用於首次發布", async () => {
    const id = await publishPost();
    await expect(save(id, { publishedAt: new Date(Date.now() + 3_600_000).toISOString() }))
      .rejects.toMatchObject({ status: 400, message: expect.stringContaining("排程只用於首次發布") });
    expect(await postDraftUseCases.get(id)).toBeNull();
  });

  it.each([
    ["草稿", { status: "DRAFT" }],
    ["排程", { status: "SCHEDULED", publishedAt: new Date(Date.now() + 86_400_000) }],
    ["已發布但時間未到", { publishedAt: new Date(Date.now() + 86_400_000) }],
  ])("%s不使用未發布的變更", async (_name, extra) => {
    const id = await publishPost(extra);
    await expect(save(id)).rejects.toMatchObject({ status: 409 });
    expect(await db.postDraft.count()).toBe(0);
  });

  it("不存在或在垃圾桶的文章回 404", async () => {
    const id = await publishPost();
    await postsUseCases.removePost(id);
    await expect(save(id)).rejects.toMatchObject({ status: 404 });
    await expect(save("missing")).rejects.toMatchObject({ status: 404 });
  });

  it("過期的修訂號不覆蓋內容，捨棄後重建也不會與舊修訂號相同", async () => {
    const id = await publishPost();
    const first = await save(id, { title: "甲" });
    const second = await save(id, { title: "乙" }, first.revision);
    for (const revision of [0, first.revision]) {
      await expect(save(id, { title: "丙" }, revision)).rejects.toMatchObject({ status: 412 });
      await expect(postDraftUseCases.discard(id, { revision })).rejects.toMatchObject({ status: 412 });
    }
    expect(await postDraftUseCases.get(id)).toMatchObject({ content: { title: "乙" } });

    await postDraftUseCases.discard(id, { revision: second.revision });
    expect(await postDraftUseCases.get(id)).toBeNull();
    await expect(save(id, {}, second.revision)).rejects.toMatchObject({ status: 412 });
    expect((await save(id)).revision).toBeGreaterThan(second.revision);
  });

  it.each([false, true])("兩人同時儲存只有一人成功（已有變更：%s）", async (existing) => {
    const id = await publishPost();
    const revision = existing ? (await save(id)).revision : 0;
    const results = await overlap([id], () => save(id, { title: "甲" }, revision), () => save(id, { title: "乙" }, revision));

    const winner = results.findIndex(({ status }) => status === "fulfilled");
    expect(results.filter(({ status }) => status === "rejected")).toMatchObject([{ reason: { status: 412 } }]);
    expect(await postDraftUseCases.get(id)).toMatchObject({ content: { title: ["甲", "乙"][winner] } });
  });
});

describe("捨棄", () => {
  it("沒有變更時回 404；公開內容不受影響", async () => {
    const id = await publishPost();
    const before = await stored(id);
    await expect(postDraftUseCases.discard(id, { revision: 0 })).rejects.toMatchObject({ status: 404 });
    await postDraftUseCases.discard(id, { revision: (await save(id)).revision });
    expect(await stored(id)).toEqual(before);
  });

  it("文章下架後不再讀到殘留的變更，仍可捨棄但不能發布", async () => {
    const id = await publishPost();
    const { revision } = await save(id);
    await db.post.update({ where: { id }, data: { status: "DRAFT" } });
    expect(await postDraftUseCases.get(id)).toBeNull();
    await expect(publish(id, revision)).rejects.toMatchObject({ status: 409 });
    await postDraftUseCases.discard(id, { revision });
    expect(await db.postDraft.count()).toBe(0);
  });
});

describe("發布", () => {
  it("一次更新所有欄位、保存發布前的版本、移除變更，並保留精選狀態", async () => {
    const [oldCategory, newCategory, newTag] = [await category("old"), await category("new"), await tag("new")];
    const industry = await db.industry.create({ data: { slug: "medical", name: "醫療" } });
    const id = await publishPost({ featured: true, seoTitle: "舊 SEO", categoryIds: [oldCategory] });
    const patch = {
      type: "CASE", coverImage: "/images/new.png", coverImageAlt: "替代", readingTime: "5 分鐘", allowRawHtml: true, showRawHtmlToc: true,
      seoTitle: "新 SEO", seoDescription: "新描述", ogImage: "/images/og.png", publishedAt: "2026-02-01T00:00:00.000Z",
      categoryIds: [newCategory], tagIds: [newTag], industryId: industry.id, metrics: [metric], brandName: "品牌", brandPublic: true,
    };
    const { revision } = await save(id, patch);

    const editor = await createEditor();
    const result = await postDraftUseCases.publish(id, { revision }, editor.id);

    const { categoryIds: _c, tagIds: _t, publishedAt, ...scalars } = patch;
    const post = await stored(id);
    expect(post).toMatchObject({ ...changed, ...scalars, publishedAt: new Date(publishedAt), status: "PUBLISHED", featured: true });
    expect([post.categories, post.tags].map((rows) => rows.map((row) => row.id))).toEqual([[newCategory], [newTag]]);
    expect(result).toMatchObject({ publicRevision: post.updatedAt.getTime(), skippedCategories: [], skippedTags: [] });
    // 代稱沒有改變，其餘欄位都列入
    expect([...result.changedFields].sort()).toEqual([
      "title", "excerpt", "content", ...Object.keys(patch),
    ].sort());
    expect(await versions(id)).toMatchObject([{ title: "公開標題", editorId: editor.id, snapshot: { seoTitle: "舊 SEO", featured: true, categories: [{ id: oldCategory }] } }]);
    expect(await postDraftUseCases.get(id)).toBeNull();
  });

  it("沒有變更時回 404，修訂號不符回 412", async () => {
    const id = await publishPost();
    await expect(publish(id, 0)).rejects.toMatchObject({ status: 404 });
    const { revision } = await save(id);
    await save(id, { title: "較新" }, revision);
    await expect(publish(id, revision)).rejects.toMatchObject({ status: 412 });
    expect(await stored(id)).toMatchObject(original);
  });

  it("公開內容在期間更新時須確認；確認後又更新則再次確認", async () => {
    const id = await publishPost();
    const { revision } = await save(id);
    const update = async (title: string) => {
      await overwriteByImport(title);
      return (await stored(id)).updatedAt.getTime();
    };
    const seen = await update("別人先改");
    await expect(publish(id, revision)).rejects.toMatchObject({ status: 428, publicRevision: seen });

    const latest = await update("又更新");
    await expect(publish(id, revision, seen)).rejects.toMatchObject({ status: 428, publicRevision: latest });
    expect(await stored(id)).toMatchObject({ title: "又更新" });

    await publish(id, revision, latest);
    expect(await stored(id)).toMatchObject({ title: "新標題" });
    expect((await versions(id)).map(({ title }) => title).sort()).toEqual(["公開標題", "別人先改", "又更新"].sort());
  });

  it("以編輯者載入時的公開版本為基準；取代較新的變更時保留較舊的基準", async () => {
    const id = await publishPost();
    const loaded = (await stored(id)).updatedAt.getTime();
    await postsUseCases.setPostFeatured(id, true);
    const newer = await save(id);
    const mine = await save(id, { title: "我的" }, newer.revision, loaded);
    expect(mine.basePublicUpdatedAt.getTime()).toBe(loaded);
    await expect(publish(id, mine.revision)).rejects.toMatchObject({ status: 428 });
  });

  it("改過網址時舊網址轉到新網址", async () => {
    const id = await publishPost();
    const { revision } = await save(id, { slug: " New-Slug " });
    expect(await publish(id, revision)).toMatchObject({ changes: [{ action: "post.slug_changed" }] });
    const response = await proxy(new NextRequest("http://localhost/blog/post"));
    expect(new URL(response.headers.get("location")!).pathname).toBe("/blog/new-slug");
  });

  it("代稱已被使用時指出占用者，公開內容與變更都不變", async () => {
    const id = await publishPost();
    await publishPost({ slug: "taken", title: "占用者" });
    const { revision } = await save(id, { slug: "taken" });
    const before = await stored(id);

    await expect(publish(id, revision)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("占用者") });

    expect(await stored(id)).toEqual(before);
    expect(await versions(id)).toHaveLength(0);
    expect(await db.slugHistory.count()).toBe(0);
    expect(await postDraftUseCases.get(id)).toMatchObject({ revision, content: { slug: "taken" } });
  });

  it("略過並回報已刪除的分類與標籤，原本隱藏的關聯保留", async () => {
    const [kept, removed, hidden] = [await category("kept"), await category("removed"), await category("hidden")];
    const removedTag = await tag("removed");
    const id = await publishPost({ categoryIds: [hidden] });
    await postsUseCases.removeCategory(hidden);
    const { revision } = await save(id, { categoryIds: [kept, removed], tagIds: [removedTag] });
    await postsUseCases.removeCategory(removed);
    await postsUseCases.removeTag(removedTag);

    expect(await publish(id, revision)).toMatchObject({ skippedCategories: ["分類 removed"], skippedTags: ["標籤 removed"] });
    const post = await stored(id);
    expect(post.categories.map(({ slug }) => slug)).toEqual(["hidden", "kept"]);
    expect(post.tags).toEqual([]);
  });

  it("變更中改選的產業已刪除時擋下；沿用公開版相同的產業則可發布", async () => {
    const [current, next] = await Promise.all(["current", "next"].map((slug) => db.industry.create({ data: { slug, name: slug } })));
    const id = await publishPost({ type: "CASE", industryId: current!.id });
    const reselected = await save(id, { industryId: next!.id });
    await db.industry.updateMany({ data: { deletedAt: new Date() } });
    await expect(publish(id, reselected.revision)).rejects.toMatchObject({ status: 400, message: expect.stringContaining("產業") });
    expect(await stored(id)).toMatchObject({ industryId: current!.id, title: "公開標題" });

    const same = await save(id, { industryId: current!.id }, reselected.revision);
    await publish(id, same.revision);
    expect(await stored(id)).toMatchObject({ industryId: current!.id, title: "新標題" });
  });

  it("公開指標有無法讀取的項目且未修改時，發布不覆寫原資料", async () => {
    const id = await publishPost({ type: "CASE", industryId: (await db.industry.create({ data: { slug: "i", name: "產業" } })).id });
    const broken = [metric, { name: 1 }];
    await db.post.update({ where: { id }, data: { metrics: broken } });
    const first = await save(id);
    const second = await save(id, { title: "再改" }, first.revision);
    expect(await publish(id, second.revision)).not.toMatchObject({ changedFields: expect.arrayContaining(["metrics"]) });
    expect(await stored(id)).toMatchObject({ title: "再改", metrics: broken });
  });

  it("引用已刪除媒體時拒絕，兩邊都不變", async () => {
    const id = await publishPost();
    const { revision } = await save(id, { coverImage: `/api/files/${await createUpload(new Date())}` });
    await expect(publish(id, revision)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("媒體已被刪除") });
    expect(await stored(id)).toMatchObject(original);
    expect(await postDraftUseCases.get(id)).not.toBeNull();
  });

  it("兩人同時發布只有一人成功，只留一筆版本", async () => {
    const id = await publishPost();
    const { revision } = await save(id);
    const results = await overlap([id], () => publish(id, revision), () => publish(id, revision));
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(results.find(({ status }) => status === "rejected")).toMatchObject({ reason: { status: 412 } });
    expect(await versions(id)).toHaveLength(1);
  });

  it("匯入覆寫與發布同時進行時，後者看到已更新的公開內容而要求確認或回報衝突", async () => {
    const id = await publishPost();
    const { revision } = await save(id);
    const results = await overlap<unknown>([id],
      () => publish(id, revision),
      async () => {
        const { errors } = await overwriteByImport("匯入覆寫");
        if (errors.length) throw { status: "conflict" };
      });
    const rejected = results.filter((result) => result.status === "rejected").map(({ reason }) => reason.status);
    expect(rejected).toHaveLength(1);
    expect([428, "conflict"]).toContain(rejected[0]);
    expect(await versions(id)).toHaveLength(1);
  });
});

describe("代稱競爭", () => {
  it("另一篇改用相同代稱但尚未提交時，發布等候後回報衝突", async () => {
    const id = await publishPost();
    const other = await publishPost({ slug: "other", title: "另一篇" });
    const { revision } = await save(id, { slug: "wanted" });
    let attempt: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await db.$transaction(async (tx) => {
      await tx.post.update({ where: { id: other }, data: { slug: "wanted" } });
      attempt = Promise.allSettled([publish(id, revision)]);
      await waitUntilBlocked(tx);
    });
    expect(await attempt!).toMatchObject([{ status: "rejected", reason: { status: 409, message: expect.stringContaining("另一篇") } }]);
    expect(await stored(id)).toMatchObject(original);
    expect(await postDraftUseCases.get(id)).not.toBeNull();
  });

  it("兩篇同時發布相同代稱只有一篇成功", async () => {
    const ids = [await publishPost(), await publishPost({ slug: "other" })];
    const drafts = [await save(ids[0]!, { slug: "wanted" }), await save(ids[1]!, { slug: "wanted" })];
    const results = await overlap(ids, ...ids.map((id, index) => () => publish(id, drafts[index]!.revision)));
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(results.find(({ status }) => status === "rejected")).toMatchObject({ reason: { status: 409 } });
    expect(await db.post.count({ where: { slug: "wanted" } })).toBe(1);
    expect(await db.postDraft.count()).toBe(1);
  });
});

describe("直接更新公開中的文章", () => {
  const direct = (id: string, extra: object = {}) =>
    postsUseCases.updatePostWithVersion(id, { ...original, title: "直接更新", status: "PUBLISHED", publishedAt: past, ...extra });

  it.each([["更新內容", {}], ["改回草稿", { status: "DRAFT" }]])("%s一律拒絕，公開內容與未發布的變更都不變", async (_name, extra) => {
    const id = await publishPost();
    const { revision } = await save(id);
    const before = await stored(id);
    expect(await direct(id, extra)).toEqual({ ok: false, reason: "public" });
    expect(await stored(id)).toEqual(before);
    expect(await postDraftUseCases.get(id)).toMatchObject({ revision });
  });

  it("排程時間到之後，先前開啟的編輯頁不能再直接儲存", async () => {
    const id = await publishPost({ publishedAt: new Date(Date.now() + 86_400_000) });
    const { updatedAt } = await stored(id);
    expect(await direct(id, { publishedAt: new Date(Date.now() + 86_400_000), expectedUpdatedAt: updatedAt })).toMatchObject({ ok: true });
    await db.post.update({ where: { id }, data: { publishedAt: past } });
    expect(await direct(id)).toEqual({ ok: false, reason: "public" });
  });

  it("精選切換、批次設為草稿與匯入覆寫不受影響", async () => {
    const id = await publishPost();
    expect(await postsUseCases.setPostFeatured(id, true)).toEqual({ affectsPublic: true });
    expect(await overwriteByImport("匯入")).toMatchObject({ updated: 1, errors: [] });
    expect(await postsUseCases.batchPostAction({ action: "draft", postIds: [id] })).toMatchObject({ count: 1 });
    expect(await direct(id, { status: "DRAFT" })).toMatchObject({ ok: true });
  });
});

describe("預覽", () => {
  const preview = (slug = "post") => postDraftUseCases.preview(slug);

  it("以變更的內容、分類、標籤與案例資料組成，網址維持公開代稱，不公開的資料仍不顯示", async () => {
    const industry = await db.industry.create({ data: { slug: "medical", name: "醫療" } });
    const [live, removed, tagId] = [await category("live"), await category("removed"), await tag("a")];
    const id = await publishPost();
    await save(id, {
      slug: "renamed", type: "CASE", industryId: industry.id, brandName: "秘密品牌", brandPublic: false,
      metrics: [metric, { ...metric, name: "內部數字", public: false }], categoryIds: [live, removed], tagIds: [tagId],
    });
    await postsUseCases.removeCategory(removed);

    const post = (await preview())!;
    expect(post).toMatchObject({
      id, slug: "post", type: "CASE", title: "新標題", content: "<p>新內文</p>", status: "PUBLISHED",
      categories: [{ slug: "live" }], tags: [{ slug: "a" }], caseInfo: { industry: { name: "醫療" }, metrics: [{ name: "觸及" }] },
    });
    expect(JSON.stringify(post)).not.toMatch(/秘密品牌|內部數字/);
    expect(await stored(id)).toMatchObject(original);
  });

  it("沒有變更的公開文章與草稿文章顯示原本內容；不存在或已刪除為 null", async () => {
    await publishPost();
    expect(await preview()).toMatchObject(original);
    const draft = await publishPost({ slug: "draft", status: "DRAFT" });
    expect(await preview("draft")).toMatchObject({ slug: "draft", title: "公開標題" });
    await postsUseCases.removePost(draft);
    expect(await preview("draft")).toBeNull();
    expect(await preview("missing")).toBeNull();
  });

  it("文章已下架時，殘留的變更不進入預覽", async () => {
    const id = await publishPost();
    await save(id);
    await db.post.update({ where: { id }, data: { status: "DRAFT" } });
    expect(await preview()).toMatchObject(original);
  });
});

describe("媒體引用", () => {
  it.each([
    ["封面", (src: string) => ({ coverImage: src })],
    ["分享圖片", (src: string) => ({ ogImage: src })],
    ["內文", (src: string) => ({ content: `<img src="${src}">` })],
  ])("只被變更的%s使用的圖片不可刪除並指出文章，捨棄後可以", async (_name, withMedia) => {
    const id = await publishPost();
    const upload = await createUpload();
    const { revision } = await save(id, withMedia(`/api/files/${upload}`));

    const blocked = await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(upload);
    expect(blocked).toMatchObject({ ok: false, reason: "referenced", references: [{ resourceType: "post-draft", resourceId: id }] });
    expect(JSON.stringify(blocked)).toContain("公開標題");

    await postDraftUseCases.discard(id, { revision });
    expect(await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(upload)).toEqual({ ok: true });
  });

  it("儲存新圖片時同時刪圖，刪圖等儲存提交後被擋下", async () => {
    const id = await publishPost();
    const upload = await createUpload();
    const coverImage = `/api/files/${upload}`;
    let saving: ReturnType<typeof save> | undefined;
    let deleting: Promise<unknown> | undefined;
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Post" WHERE "id" = ${id} FOR UPDATE`;
      saving = save(id, { coverImage });
      await waitUntilBlocked(tx);
      deleting = mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(upload);
      await waitUntilBlocked(tx, 2);
    });
    await saving;
    expect(await deleting).toMatchObject({ ok: false, reason: "referenced", references: [{ resourceType: "post-draft" }] });
  });

  /** 發布與刪圖以指定順序排隊等鎖，放行後都要完成。 */
  async function interleave(hold: (tx: Prisma.TransactionClient, id: string) => Promise<unknown>, publishFirst: boolean) {
    const id = await publishPost();
    const upload = await createUpload();
    const { revision } = await save(id, { coverImage: `/api/files/${upload}` });
    const operations = [() => publish(id, revision), () => mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(upload)];
    if (!publishFirst) operations.reverse();
    const pending: Promise<unknown>[] = [];
    await db.$transaction(async (tx) => {
      await hold(tx, id);
      for (const [index, operation] of operations.entries()) {
        pending.push(operation());
        await waitUntilBlocked(tx, index + 1);
      }
    });
    const results = await Promise.all(pending);
    expect(publishFirst ? results[1] : results[0]).toMatchObject({ ok: false, reason: "referenced" });
    expect(await stored(id)).toMatchObject({ coverImage: `/api/files/${upload}` });
  }

  it("發布等文章鎖時刪圖，不死結且圖片保留", () =>
    interleave((tx, id) => tx.$queryRaw`SELECT "id" FROM "Post" WHERE "id" = ${id} FOR UPDATE`, true));

  it("刪圖先排隊時發布，不死結且圖片保留", () =>
    interleave((tx) => lockMediaReferencesShared(tx), false));
});

describe.each([
  {
    name: "分類", field: "categoryIds" as const, relation: "categories" as const, create: category,
    merge: postsUseCases.mergeCategory, undo: postsUseCases.undoCategoryMerge, remove: postsUseCases.removeCategory, skipped: "skippedCategories",
  },
  {
    name: "標籤", field: "tagIds" as const, relation: "tags" as const, create: tag,
    merge: postsUseCases.mergeTag, undo: postsUseCases.undoTagMerge, remove: postsUseCases.removeTag, skipped: "skippedTags",
  },
])("合併$name", ({ field, relation, create, merge, undo, remove, skipped }) => {
  const slugsOf = async (id: string) => (await stored(id))[relation].map(({ slug }) => slug);
  let source: string, target: string;
  beforeEach(async () => { [source, target] = [await create("source"), await create("target")]; });

  it("讀取與發布時改用目標並去除重複，不影響修訂號與編輯時間", async () => {
    const other = await create("other");
    const only = await publishPost();
    const both = await publishPost({ slug: "both" });
    const drafts = [await save(only, { [field]: [other, source] }), await save(both, { slug: "both", [field]: [target, other, source] })];

    await merge(source, target);

    const [first, second] = [await postDraftUseCases.get(only), await postDraftUseCases.get(both)];
    expect(first).toMatchObject({ content: { [field]: [other, target] }, revision: drafts[0]!.revision, updatedAt: drafts[0]!.updatedAt });
    expect(second).toMatchObject({ content: { [field]: [target, other] } });
    await publish(only, drafts[0]!.revision);
    expect(await slugsOf(only)).toEqual(["other", "target"]);
  });

  it.each([true, false])("合併後以舊分頁的內容儲存再發布，文章仍在目標（合併前已有變更：%s）", async (existing) => {
    const id = await publishPost({ [field]: [source] });
    const loaded = (await stored(id)).updatedAt.getTime();
    const revision = existing ? (await save(id, { [field]: [source] })).revision : 0;
    await merge(source, target);

    const stale = await save(id, { [field]: [source] }, revision, loaded);
    expect(stale.content[field]).toEqual([target]);
    expect(await publish(id, stale.revision)).toMatchObject({ [skipped]: [] });
    expect(await slugsOf(id)).toEqual(["target"]);
  });

  it("合併前開啟的新增頁送出來源時，文章直接屬於目標", async () => {
    await merge(source, target);
    const id = await publishPost({ [field]: [source, target] });
    expect(await slugsOf(id)).toEqual(["target"]);
  });

  it("儲存尚未提交時完成合併，發布後文章在目標", async () => {
    const id = await publishPost();
    const { revision } = await save(id);
    let saving: ReturnType<typeof save> | undefined;
    await db.$transaction(async (tx) => {
      // 儲存停在寫入變更的那一步，合併此時看不到它使用來源
      await tx.$queryRaw`SELECT "postId" FROM "PostDraft" WHERE "postId" = ${id} FOR UPDATE`;
      saving = save(id, { [field]: [source] }, revision);
      await waitUntilBlocked(tx);
      await merge(source, target);
    });
    const saved = await saving!;
    expect(await publish(id, saved.revision)).toMatchObject({ [skipped]: [] });
    expect(await slugsOf(id)).toEqual(["target"]);
  });

  it("連續合併時改用最後的目標；最後的目標已刪除則略過並回報", async () => {
    const last = await create("last");
    const [kept, dropped] = [await publishPost(), await publishPost({ slug: "dropped" })];
    const drafts = [await save(kept, { [field]: [source, target] }), await save(dropped, { slug: "dropped", [field]: [source] })];
    await merge(source, target);
    await merge(target, last);
    expect(await publish(kept, drafts[0]!.revision)).toMatchObject({ [skipped]: [] });
    expect(await slugsOf(kept)).toEqual(["last"]);

    await remove(last);
    expect(await publish(dropped, drafts[1]!.revision)).toMatchObject({ [skipped]: [expect.stringContaining("source")] });
    expect(await slugsOf(dropped)).toEqual([]);
  });

  it("已合併的項目不能再刪除，發布仍找得到目標", async () => {
    const id = await publishPost();
    const { revision } = await save(id, { [field]: [source] });
    await merge(source, target);
    await expect(remove(source)).rejects.toMatchObject({ status: 404 });
    expect(await publish(id, revision)).toMatchObject({ [skipped]: [] });
    expect(await slugsOf(id)).toEqual(["target"]);
  });

  it("撤銷後發布需確認，確認後在原項目", async () => {
    const id = await publishPost({ [field]: [source] });
    const { revision } = await save(id, { [field]: [source] });
    await merge(source, target);
    await undo(source);
    const current = (await stored(id)).updatedAt.getTime();
    await expect(publish(id, revision)).rejects.toMatchObject({ status: 428, publicRevision: current });
    await publish(id, revision, current);
    expect(await slugsOf(id)).toEqual(["source"]);
  });

  it("合併後才開啟、還沒有變更的分頁，撤銷後首次儲存並發布須確認", async () => {
    const id = await publishPost({ [field]: [source] });
    await merge(source, target);
    const loaded = (await stored(id)).updatedAt.getTime();
    await undo(source);

    const { revision } = await save(id, { [field]: [target] }, 0, loaded);
    await expect(publish(id, revision)).rejects.toMatchObject({ status: 428 });
    expect(await slugsOf(id)).toEqual(["source"]);
  });

  it("合併期間以目標儲存的變更，撤銷後須確認才能蓋掉撤銷結果", async () => {
    const id = await publishPost({ [field]: [source] });
    await merge(source, target);
    const { revision } = await save(id, { [field]: [target] });
    await undo(source);

    const current = (await stored(id)).updatedAt.getTime();
    await expect(publish(id, revision)).rejects.toMatchObject({ status: 428, publicRevision: current });
    expect(await slugsOf(id)).toEqual(["source"]);
    await publish(id, revision, current);
    expect(await slugsOf(id)).toEqual(["target"]);
  });

  it.each([true, false])("與發布同時進行時，來源的文章最後屬於目標（發布先排隊：%s）", async (publishFirst) => {
    const id = await publishPost({ [field]: [source] });
    const { revision } = await save(id, { [field]: [source] });
    const operations: Array<() => Promise<unknown>> = [() => publish(id, revision), () => merge(source, target)];
    if (!publishFirst) operations.reverse();
    const pending: Promise<unknown>[] = [];
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Post" WHERE "id" = ${id} FOR UPDATE`;
      for (const [index, operation] of operations.entries()) {
        pending.push(operation());
        await waitUntilBlocked(tx, index + 1);
      }
    });
    await Promise.all(pending);
    expect(await slugsOf(id)).toEqual(["target"]);
  });
});
