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

/** 先占住文章，讓操作依序排隊等鎖，全部到齊才放行。 */
async function overlap<T>(ids: string[], ...operations: Array<() => Promise<T>>) {
  let pending: Promise<PromiseSettledResult<T>[]> | undefined;
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Post" WHERE "id" = ANY(${ids}::text[]) FOR UPDATE`;
    const started: Promise<T>[] = [];
    for (const operation of operations) {
      started.push(operation());
      pending = Promise.allSettled(started);
      await waitUntilBlocked(tx, started.length);
    }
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

const pendingList = { pending: true, deleted: false, sort: "updated-desc" as const, page: 1, pageSize: 20 };

describe("捨棄", () => {
  it("沒有變更時回 404；公開內容不受影響", async () => {
    const id = await publishPost();
    const before = await stored(id);
    await expect(postDraftUseCases.discard(id, { revision: 0 })).rejects.toMatchObject({ status: 404 });
    await postDraftUseCases.discard(id, { revision: (await save(id)).revision });
    expect(await stored(id)).toEqual(before);
  });

  it("未公開文章殘留的變更仍讀得到，不能發布；捨棄後不再擋住刪除圖片", async () => {
    const id = await publishPost();
    const upload = await createUpload();
    const { revision } = await save(id, { coverImage: `/api/files/${upload}` });
    await db.post.update({ where: { id }, data: { status: "DRAFT" } });
    expect(await postDraftUseCases.get(id)).toMatchObject({ revision, content: { title: "新標題" } });
    expect((await postsUseCases.listAdminPosts(pendingList)).data).toMatchObject([{ id, hasPendingChanges: true }]);
    await expect(publish(id, revision)).rejects.toMatchObject({ status: 409, code: "POST_NOT_PUBLIC" });
    expect(await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(upload)).toMatchObject({ ok: false });

    await postDraftUseCases.discard(id, { revision });
    expect(await db.postDraft.count()).toBe(0);
    expect(await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(upload)).toEqual({ ok: true });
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
    await overwriteByImport("匯入");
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
    expect(await direct(id, extra)).toEqual({ ok: false, reason: "public", publishedAt: past });
    expect(await stored(id)).toEqual(before);
    expect(await postDraftUseCases.get(id)).toMatchObject({ revision });
  });

  it("排程時間到之後，先前開啟的編輯頁不能再直接儲存", async () => {
    const id = await publishPost({ publishedAt: new Date(Date.now() + 86_400_000) });
    const { updatedAt } = await stored(id);
    expect(await direct(id, { publishedAt: new Date(Date.now() + 86_400_000), expectedUpdatedAt: updatedAt })).toMatchObject({ ok: true });
    await db.post.update({ where: { id }, data: { publishedAt: past } });
    expect(await direct(id)).toEqual({ ok: false, reason: "public", publishedAt: past });
  });

  it("精選切換、批次設為草稿與匯入覆寫不受影響", async () => {
    const id = await publishPost();
    expect(await postsUseCases.setPostFeatured(id, true)).toEqual({ affectsPublic: true });
    expect(await overwriteByImport("匯入")).toMatchObject({ updated: 1, errors: [] });
    expect(await postDraftUseCases.withdraw([id], null)).toMatchObject({ count: 1 });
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

  it("排程中的文章維持不提供預覽", async () => {
    await publishPost({ status: "SCHEDULED", publishedAt: new Date(Date.now() + 86_400_000) });
    expect(await preview()).toBeNull();
  });

  it("文章已下架時，殘留的變更不進入預覽", async () => {
    const id = await publishPost();
    await save(id);
    await db.post.update({ where: { id }, data: { status: "DRAFT" } });
    expect(await preview()).toMatchObject(original);
  });
});

describe("改回草稿", () => {
  const withdraw = (...ids: string[]) => postDraftUseCases.withdraw(ids, null);

  it("變更併入文章後下架，保存下架前的版本，精選與舊網址紀錄保留", async () => {
    const [kept, picked, tagId] = [await category("kept"), await category("picked"), await tag("a")];
    const id = await publishPost({ featured: true, categoryIds: [kept], readingTime: "3 分鐘" });
    await save(id, { slug: "renamed", seoTitle: "新 SEO", categoryIds: [picked], tagIds: [tagId] });

    expect(await withdraw(id)).toEqual({ count: 1, results: [{ id, ok: true }] });

    expect(await stored(id)).toMatchObject({
      ...changed, slug: "renamed", status: "DRAFT", featured: true, readingTime: "3 分鐘", seoTitle: "新 SEO", publishedAt: past,
      categories: [{ slug: "picked" }], tags: [{ slug: "a" }],
    });
    expect(await versions(id)).toMatchObject([{ title: "公開標題", content: "<p>公開內文</p>" }]);
    expect(await db.slugHistory.findMany()).toMatchObject([{ slug: "post", resourceId: id }]);
    expect(await db.postDraft.count()).toBe(0);
    for (const slug of ["post", "renamed"]) expect(await postsUseCases.getReadablePostBySlug({ slug, allowDraft: false })).toBeNull();
  });

  it("不符發布條件仍可併入：案例的產業已刪除、內容待補", async () => {
    const industry = await db.industry.create({ data: { slug: "medical", name: "醫療" } });
    const id = await publishPost();
    await save(id, { type: "CASE", industryId: industry.id, excerpt: "【待補】", metrics: [metric] });
    await db.industry.update({ where: { id: industry.id }, data: { deletedAt: new Date() } });
    expect(await withdraw(id)).toMatchObject({ count: 1 });
    expect(await stored(id)).toMatchObject({ status: "DRAFT", type: "CASE", industryId: industry.id, excerpt: "【待補】", metrics: [metric] });
  });

  it("後來刪除的分類保留關聯，復原後找得回來；無法讀取的指標不覆寫", async () => {
    const removed = await category("removed");
    const id = await publishPost();
    const raw = [{ name: 1 }];
    await db.post.update({ where: { id }, data: { metrics: raw } });
    await save(id, { categoryIds: [removed] });
    await postsUseCases.removeCategory(removed);
    expect(await withdraw(id)).toMatchObject({ count: 1 });
    expect(await stored(id)).toMatchObject({ metrics: raw, categories: [{ slug: "removed" }] });
  });

  it("單篇改回草稿回報下架與改網址的紀錄；再次操作沒有改變，無法併入時丟出原因", async () => {
    const id = await publishPost();
    await save(id, { slug: "renamed" });
    const changes = await postDraftUseCases.withdrawOne(id, null);
    expect(changes).toContainEqual({ action: "post.unpublished", summary: { scope: "ARTICLE", fromStatus: "PUBLISHED", toStatus: "DRAFT" } });
    expect(await stored(id)).toMatchObject({ status: "DRAFT", slug: "renamed", title: "新標題" });
    expect(await postDraftUseCases.withdrawOne(id, null)).toBeNull();

    const blocked = await publishPost({ slug: "blocked" });
    await save(blocked, { slug: "renamed" });
    await expect(postDraftUseCases.withdrawOne(blocked, null)).rejects.toMatchObject({ status: 409 });
    expect(await stored(blocked)).toMatchObject({ status: "PUBLISHED", slug: "blocked" });
  });

  it("沒有未發布變更的單篇改回草稿也留下下架紀錄", async () => {
    expect(await postDraftUseCases.withdrawOne(await publishPost(), null))
      .toEqual([{ action: "post.unpublished", summary: { scope: "ARTICLE", fromStatus: "PUBLISHED", toStatus: "DRAFT" } }]);
  });

  it("無法併入的文章略過並說明原因，內容與變更都不變，不影響其他文章", async () => {
    const upload = await createUpload();
    const cases: Array<[string, object, RegExp]> = [
      ["occupied", { slug: "taken" }, /占用者/],
      ["invalid", { slug: "a b" }, /代稱/],
      ["empty", { slug: "empty", title: " ", excerpt: "" }, /標題、摘要/],
      ["media", { slug: "media", coverImage: `/api/files/${upload}` }, /圖片|媒體|檔案/],
    ];
    const ids: string[] = [];
    for (const [slug, content] of cases) {
      const id = await publishPost({ slug });
      await save(id, content);
      ids.push(id);
    }
    await publishPost({ slug: "taken", title: "占用者" });
    await db.upload.update({ where: { id: upload }, data: { deletedAt: new Date() } });
    const plain = await publishPost({ slug: "plain" });
    const read = () => db.post.findMany({ where: { id: { in: ids } }, orderBy: { id: "asc" } });
    const before = await read();

    const { count, results } = await withdraw(...ids, plain);

    expect(count).toBe(1);
    cases.forEach(([, , reason], index) =>
      expect(results[index]).toMatchObject({ id: ids[index], ok: false, error: "blocked", reason: expect.stringMatching(reason) }));
    expect(results.at(-1)).toEqual({ id: plain, ok: true });
    expect(await read()).toEqual(before);
    expect(await db.postDraft.count()).toBe(ids.length);
    expect(await db.postVersion.count()).toBe(0);
  });

  it.each([true, false])("與儲存同時進行，已儲存的內容不遺失（改回草稿先排隊：%s）", async (first) => {
    const id = await publishPost();
    const { revision } = await save(id, { title: "甲" });
    const operations = [() => withdraw(id), () => save(id, { title: "乙" }, revision)];
    const outcomes = await overlap<unknown>([id], ...(first ? operations : operations.reverse()));

    expect(await stored(id)).toMatchObject({ status: "DRAFT", title: first ? "甲" : "乙" });
    if (first) expect(outcomes[1]).toMatchObject({ status: "rejected", reason: { status: 409, code: "POST_NOT_PUBLIC" } });
    else expect(outcomes.map(({ status }) => status)).toEqual(["fulfilled", "fulfilled"]);
    expect(await db.postDraft.count()).toBe(0);
  });

  it("檢查當下才存入第一份變更時，變更仍會併入", async () => {
    const id = await publishPost();
    const publicRevision = (await stored(id)).updatedAt.getTime();
    await overlap<unknown>([id], () => save(id, {}, 0, publicRevision), () => withdraw(id));
    expect(await stored(id)).toMatchObject({ status: "DRAFT", title: "新標題" });
    expect(await db.postDraft.count()).toBe(0);
  });

  it.each([true, false])("與發布同時進行，原公開內容可由版本找回（改回草稿先排隊：%s）", async (first) => {
    const id = await publishPost();
    const { revision } = await save(id);
    const operations = [() => withdraw(id), () => publish(id, revision)];
    await overlap<unknown>([id], ...(first ? operations : operations.reverse()));
    expect(await stored(id)).toMatchObject({ status: "DRAFT", title: "新標題" });
    expect(await versions(id)).toMatchObject([{ title: "公開標題" }]);
    expect(await db.postDraft.count()).toBe(0);
  });
});

describe("不影響公開內容的操作", () => {
  it("切換精選後發布不需再確認，先前開啟的編輯頁也一樣", async () => {
    const id = await publishPost();
    const opened = (await stored(id)).updatedAt.getTime();
    const { revision } = await save(id, {}, 0, opened);
    await postsUseCases.setPostFeatured(id, true);
    const next = await save(id, { title: "再改" }, revision, opened);
    await publish(id, next.revision);
    expect(await stored(id)).toMatchObject({ title: "再改", featured: true });
  });

  it("切換精選之外公開內容也更新過時，仍須確認", async () => {
    const id = await publishPost();
    const { revision } = await save(id);
    await overwriteByImport("匯入");
    await postsUseCases.setPostFeatured(id, true);
    await expect(publish(id, revision)).rejects.toMatchObject({ status: 428 });
  });

  it("切換精選與發布同時進行，精選與新內容都保留", async () => {
    const id = await publishPost();
    const { revision } = await save(id);
    await overlap<unknown>([id], () => postsUseCases.setPostFeatured(id, true), () => publish(id, revision));
    expect(await stored(id)).toMatchObject({ title: "新標題", featured: true });
  });

  it.each([
    ["單篇", (id: string) => postsUseCases.removePost(id)],
    ["批次", (id: string) => postsUseCases.batchPostAction({ action: "delete", postIds: [id] })],
  ])("%s移到垃圾桶時變更保留；還原後可直接發布", async (_name, remove) => {
    const id = await publishPost();
    const { revision } = await save(id);
    await remove(id);
    await expect(publish(id, revision)).rejects.toMatchObject({ status: 404 });
    expect((await postsUseCases.listAdminPosts(pendingList)).pagination.total).toBe(0);
    expect((await postsUseCases.listAdminPosts({ ...pendingList, deleted: true })).pagination.total).toBe(1);

    await postsUseCases.restorePost(id);
    expect(await postDraftUseCases.get(id)).toMatchObject({ revision });
    await publish(id, revision);
    expect(await stored(id)).toMatchObject({ ...changed, deletedAt: null });
  });
});

describe("後台列表", () => {
  it("標示並篩選有未發布變更的文章，筆數與列表一致，不含垃圾桶與另一種類型", async () => {
    const industry = await db.industry.create({ data: { slug: "medical", name: "醫療" } });
    const pending = await publishPost({ slug: "pending" });
    const plain = await publishPost({ slug: "plain" });
    const trashed = await publishPost({ slug: "trashed" });
    const study = await publishPost({ slug: "study", type: "CASE", industryId: industry.id });
    for (const [id, slug] of [[pending, "pending"], [trashed, "trashed"], [study, "study"]] as const) await save(id, { slug });
    await postsUseCases.removePost(trashed);

    const all = await postsUseCases.listAdminPosts({ ...pendingList, type: "ARTICLE", pending: undefined });
    expect(new Map(all.data.map(({ id, hasPendingChanges }) => [id, hasPendingChanges]))).toEqual(new Map([[pending, true], [plain, false]]));
    const filtered = await postsUseCases.listAdminPosts({ ...pendingList, type: "ARTICLE" });
    expect(filtered.data.map(({ id }) => id)).toEqual([pending]);
    expect(filtered.pagination.total).toBe(1);
    expect((await postsUseCases.listAdminPosts({ ...pendingList, type: "CASE" })).data.map(({ id }) => id)).toEqual([study]);
  });

  it("垃圾桶預設先列最近刪除的文章", async () => {
    const [older, newer] = [await publishPost({ slug: "older" }), await publishPost({ slug: "newer" })];
    await postsUseCases.removePost(newer);
    await postsUseCases.removePost(older);
    const trash = await postsUseCases.listAdminPosts({ ...pendingList, pending: undefined, deleted: true });
    expect(trash.data.map(({ id }) => id)).toEqual([older, newer]);
  });
});

describe("還原版本", () => {
  const restore = (id: string, versionId: string, draftRevision = 0) =>
    postDraftUseCases.restoreVersion(id, versionId, { draftRevision }, null);

  /** 公開內容為「新標題」，並有一筆「公開標題」的版本。 */
  async function publishedTwice(extra: object = {}) {
    const id = await publishPost(extra);
    await publish(id, (await save(id)).revision);
    return { id, versionId: (await versions(id))[0]!.id };
  }

  it("公開中的文章還原到未發布的變更，公開內容與版本不變，發布後才更新", async () => {
    const [kept, removed] = [await category("kept"), await category("removed")];
    const { id, versionId } = await publishedTwice({ seoTitle: "舊 SEO", categoryIds: [kept, removed] });
    await postsUseCases.removeCategory(removed);
    const before = await stored(id);

    expect(await postsUseCases.restorePostVersion(id, versionId)).toEqual({ ok: false, error: "public" });
    expect(await restore(id, versionId)).toEqual({ skippedCategories: ["分類 removed"], skippedTags: [], warnings: [] });

    expect(await stored(id)).toEqual(before);
    expect(await versions(id)).toHaveLength(1);
    const draft = (await postDraftUseCases.get(id))!;
    expect(draft).toMatchObject({ content: { ...original, seoTitle: "舊 SEO", publishedAt: past, categoryIds: [kept] }, basePublicUpdatedAt: before.updatedAt });
    await publish(id, draft.revision);
    expect(await stored(id)).toMatchObject({ ...original, status: "PUBLISHED" });
    expect(await versions(id)).toHaveLength(2);
  });

  it("已有變更時須帶上看到的修訂號才會取代；下架後回報狀態已改變", async () => {
    const { id, versionId } = await publishedTwice();
    const { revision } = await save(id, { title: "編輯中" });
    await expect(restore(id, versionId)).rejects.toMatchObject({ status: 412 });
    expect(await postDraftUseCases.get(id)).toMatchObject({ content: { title: "編輯中" }, revision });
    await restore(id, versionId, revision);
    expect(await postDraftUseCases.get(id)).toMatchObject({ content: { title: "公開標題" } });

    await expect(restore(id, "missing")).rejects.toMatchObject({ status: 404 });
    await db.post.update({ where: { id }, data: { status: "DRAFT" } });
    await expect(restore(id, versionId)).rejects.toMatchObject({ status: 409 });
  });

  it("沒有擴充欄位的舊版本只還原標題、摘要與內文，其他欄位沿用公開內容而非被取代的變更", async () => {
    const [kept, other] = [await category("kept"), await category("other")];
    const tagId = await tag("kept");
    const current = { coverImage: "/cover.png", coverImageAlt: "封面", readingTime: "3 分鐘", seoTitle: "公開 SEO", seoDescription: "公開說明" };
    const id = await publishPost({ ...current, categoryIds: [kept], tagIds: [tagId] });
    const before = await stored(id);
    const old = { title: "舊標題", excerpt: "舊摘要", content: "<p>舊內文</p>" };
    const { id: versionId } = await db.postVersion.create({ data: { postId: id, ...old } });
    const { revision } = await save(id, { seoTitle: "變更 SEO", coverImageAlt: "變更封面", categoryIds: [other], tagIds: [] });

    expect(await restore(id, versionId, revision)).toEqual({ skippedCategories: [], skippedTags: [], warnings: [] });
    expect(await stored(id)).toEqual(before);
    const draft = (await postDraftUseCases.get(id))!;
    expect(draft.content).toMatchObject({ ...old, ...current, slug: "post", categoryIds: [kept], tagIds: [tagId] });

    await publish(id, draft.revision);
    expect(await stored(id)).toMatchObject({ ...old, ...current, status: "PUBLISHED", categories: [{ id: kept }], tags: [{ id: tagId }] });
  });

  it("公開指標無法讀取時維持原資料，不留下被取代變更的指標", async () => {
    const { id, versionId } = await publishedTwice();
    const raw = [{ name: 1 }];
    await db.post.update({ where: { id }, data: { metrics: raw } });
    const { revision } = await save(id, { metrics: [metric] });
    await restore(id, versionId, revision);
    expect((await db.postDraft.findUniqueOrThrow({ where: { postId: id } })).metrics).toEqual(raw);
  });
});

describe("匯入會下架有變更的文章", () => {
  const importAs = (status: string, publishedAt = past) => postsUseCases.importPosts({
    posts: [{ ...original, title: "匯入", status, publishedAt: publishedAt.toISOString() }], mode: "overwrite",
  });
  const future = new Date(Date.now() + 86_400_000);

  it.each([["改為草稿", "DRAFT", past], ["改為排程", "SCHEDULED", future], ["發布時間在未來", "PUBLISHED", future]] as const)(
    "%s時略過該篇並說明，公開內容與變更都不變", async (_name, status, publishedAt) => {
      const id = await publishPost();
      const { revision } = await save(id);
      const before = await stored(id);
      expect(await importAs(status, publishedAt)).toMatchObject({ updated: 0, errors: [expect.stringMatching(/post.*未發布的變更.*發布或捨棄/)] });
      expect(await stored(id)).toEqual(before);
      expect(await versions(id)).toHaveLength(0);
      expect(await postDraftUseCases.get(id)).toMatchObject({ revision });
    });

  it("仍公開時直接更新公開內容並保留變更", async () => {
    const id = await publishPost();
    const { revision } = await save(id);
    expect(await importAs("PUBLISHED")).toMatchObject({ updated: 1, errors: [] });
    expect(await stored(id)).toMatchObject({ title: "匯入" });
    expect(await postDraftUseCases.get(id)).toMatchObject({ revision });
  });

  it("變更在匯入讀取文章後才存入時，仍不會下架", async () => {
    const id = await publishPost();
    const publicRevision = (await stored(id)).updatedAt.getTime();
    await overlap<unknown>([id], () => save(id, {}, 0, publicRevision), () => importAs("DRAFT"));
    expect((await stored(id)).status).toBe("PUBLISHED");
    expect(await db.postDraft.count()).toBe(1);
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
