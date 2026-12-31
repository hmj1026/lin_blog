import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as feed } from "@/app/feed.xml/route";
import sitemap from "@/app/sitemap";
import { postDraftUseCases, postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { restoreVersion } from "./helpers/edit-post";

const db = createTestPrismaClient();
beforeEach(() => truncateAll(db));
afterAll(() => db.$disconnect());

const past = new Date("2026-01-01T00:00:00Z");
const future = new Date(Date.now() + 86_400_000);
const content = { slug: "post", title: "標題", excerpt: "摘要", content: "<p>內文</p>" };
const seed = (patch: Record<string, unknown> = {}) => db.post.create({ data: { ...content, status: "DRAFT", ...patch } });
const stored = (id: string) => db.post.findUniqueOrThrow({ where: { id } });
const update = (id: string, patch: object) => postsUseCases.updatePostWithVersion(id, { ...content, status: "PUBLISHED", ...patch });
const importPost = (patch: object) => postsUseCases.importPosts({ posts: [{ ...content, status: "PUBLISHED", ...patch }], mode: "overwrite" });

/** 執行後儲存的時間須為執行期間的整秒，與編輯頁欄位的精度相同。 */
async function expectFilled(work: () => Promise<string>) {
  const start = Math.floor(Date.now() / 1000) * 1000;
  const { status, publishedAt } = await stored(await work());
  expect(status).toBe("PUBLISHED");
  expect(publishedAt!.getTime()).toBeGreaterThanOrEqual(start);
  expect(publishedAt!.getTime()).toBeLessThanOrEqual(Date.now());
  expect(publishedAt!.getMilliseconds()).toBe(0);
  return publishedAt!;
}

/** 公開中的文章存一份變更後發布。 */
async function publishChanges(id: string, patch: object) {
  const { slug, updatedAt } = await stored(id);
  const { revision } = await postDraftUseCases.save(id, { content: { ...content, slug, ...patch }, revision: 0, publicRevision: updatedAt.getTime() }, null);
  return postDraftUseCases.publish(id, { revision }, null);
}

describe("沒有填發布時間時，公開當下自動填入", () => {
  it.each(["ARTICLE", "CASE"] as const)("新增並發布（%s）", async (type) => {
    const industry = await db.industry.create({ data: { slug: "medical", name: "醫療" } });
    await expectFilled(async () => (await postsUseCases.createPost({
      ...content, type, status: "PUBLISHED", publishedAt: null, industryId: type === "CASE" ? industry.id : null,
    })).id);
  });

  it("更新草稿並發布，回傳實際寫入的時間", async () => {
    const { id } = await seed();
    const filled = await expectFilled(async () => {
      const result = await update(id, { publishedAt: null });
      expect(result).toMatchObject({ ok: true, isPublic: true, changes: [{ action: "post.published" }] });
      return id;
    });
    // 之後以同一份內容為準：清單、RSS 與 sitemap 都使用這個時間
    expect((await postsUseCases.listPublishedPosts())[0]!.publishedAt).toEqual(filled);
    expect(await (await feed()).text()).toContain(`<pubDate>${filled.toUTCString()}</pubDate>`);
    expect((await sitemap()).find(({ url }) => url.endsWith("/blog/post"))!.lastModified).toBe(filled.toISOString());
  });

  it("更新的回傳值就是資料庫中的時間", async () => {
    const { id } = await seed();
    const result = await update(id, { publishedAt: null });
    expect(result).toMatchObject({ publishedAt: (await stored(id)).publishedAt });
  });

  it("批次發布", async () => {
    const { id } = await seed();
    await expectFilled(async () => {
      expect(await postsUseCases.batchPostAction({ action: "publish", postIds: [id] })).toMatchObject({ count: 1 });
      return id;
    });
  });

  it("發布未發布的變更：清空時間或公開版本本來就沒有時間", async () => {
    const cleared = await seed({ status: "PUBLISHED", publishedAt: past });
    await expectFilled(async () => {
      const result = await publishChanges(cleared.id, { publishedAt: null });
      expect(result.changedFields).toEqual(["publishedAt"]);
      expect(result.publishedAt).toEqual((await stored(cleared.id)).publishedAt);
      return cleared.id;
    });

    const legacy = await seed({ slug: "legacy", status: "PUBLISHED", publishedAt: null });
    await expectFilled(async () => {
      expect((await publishChanges(legacy.id, { title: "新標題" })).changedFields).toEqual(["title", "publishedAt"]);
      return legacy.id;
    });
  });

  it("匯入：新增與覆寫草稿", async () => {
    await expectFilled(async () => {
      expect(await importPost({})).toMatchObject({ created: 1, errors: [] });
      return (await db.post.findUniqueOrThrow({ where: { slug: "post" } })).id;
    });
    const { id } = await seed({ slug: "draft" });
    await expectFilled(async () => {
      expect(await importPost({ slug: "draft", publishedAt: null })).toMatchObject({ updated: 1, errors: [] });
      return id;
    });
  });
});

describe("已有時間的一律不變", () => {
  it("更新並發布：送出原時間或省略此欄位", async () => {
    const [sent, omitted] = [await seed({ publishedAt: past }), await seed({ slug: "omitted", publishedAt: past })];
    await update(sent.id, { publishedAt: past });
    await update(omitted.id, { slug: "omitted" });
    expect([await stored(sent.id), await stored(omitted.id)]).toMatchObject([{ publishedAt: past }, { publishedAt: past }]);
  });

  it("改回草稿再批次發布保留原時間", async () => {
    const { id } = await seed({ status: "PUBLISHED", publishedAt: past });
    await postDraftUseCases.withdrawOne(id, null);
    await postsUseCases.batchPostAction({ action: "publish", postIds: [id] });
    expect(await stored(id)).toMatchObject({ status: "PUBLISHED", publishedAt: past });
  });

  it("未來時間仍為排程：更新、批次發布與匯入", async () => {
    const [updated, batched] = [await seed(), await seed({ slug: "batched", publishedAt: future })];
    expect(await update(updated.id, { publishedAt: future })).toMatchObject({ isPublic: false, changes: [{ action: "post.scheduled" }] });
    await postsUseCases.batchPostAction({ action: "publish", postIds: [batched.id] });
    await importPost({ slug: "batched", publishedAt: null });
    expect([await stored(updated.id), await stored(batched.id)]).toMatchObject([{ publishedAt: future }, { publishedAt: future }]);
    expect(await postsUseCases.listPublishedPosts()).toEqual([]);
  });

  it("排程到期、發布變更、還原版本與垃圾桶復原", async () => {
    const { id } = await seed({ status: "SCHEDULED", publishedAt: past });
    await postsUseCases.publishScheduledPosts();
    expect(await stored(id)).toMatchObject({ status: "PUBLISHED", publishedAt: past });
    const { publishedAt } = await publishChanges(id, { title: "新標題" });
    expect(publishedAt).toEqual(past);
    const [version] = await db.postVersion.findMany({ where: { postId: id } });
    await restoreVersion(id, version!.id);
    await postsUseCases.removePost(id);
    await postsUseCases.restorePost(id);
    expect(await stored(id)).toMatchObject({ title: "標題", publishedAt: past });
  });

  it.each(["PUBLISHED", "DRAFT"])("覆寫匯入沒有時間的檔案（%s）", async (status) => {
    const { id } = await seed({ status: "PUBLISHED", publishedAt: past });
    expect(await importPost({ status, title: "匯入" })).toMatchObject({ updated: 1, errors: [] });
    expect(await stored(id)).toMatchObject({ status, title: "匯入", publishedAt: past });
  });
});

describe("沒有帶時間而改為排程時，只沿用未來的原時間", () => {
  const paths = [
    ["更新", (id: string) => update(id, { status: "SCHEDULED" })],
    ["覆寫匯入", () => importPost({ status: "SCHEDULED" })],
  ] as const;

  it.each(paths)("%s：過去的時間清空，下次排程檢查不會公開", async (_name, schedule) => {
    const { id } = await seed({ publishedAt: past });
    await schedule(id);
    expect(await postsUseCases.publishScheduledPosts()).toMatchObject({ count: 0 });
    expect(await stored(id)).toMatchObject({ status: "SCHEDULED", publishedAt: null });
  });

  it.each(paths)("%s：未來的時間保留", async (_name, schedule) => {
    const { id } = await seed({ publishedAt: future });
    await schedule(id);
    expect(await stored(id)).toMatchObject({ status: "SCHEDULED", publishedAt: future });
  });
});

describe("尚未公開時不填", () => {
  it.each(["DRAFT", "SCHEDULED"] as const)("以 %s 新增、更新與匯入", async (status) => {
    const { id } = await postsUseCases.createPost({ ...content, status, publishedAt: null });
    await update(id, { status, publishedAt: null });
    await importPost({ slug: "imported", status });
    expect(await db.post.findMany({ select: { status: true, publishedAt: true } })).toEqual([
      { status, publishedAt: null }, { status, publishedAt: null },
    ]);
  });
});
