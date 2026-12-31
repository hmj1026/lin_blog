import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { postDraftUseCases, postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { editPost } from "./helpers/edit-post";

const db = createTestPrismaClient();
afterAll(() => db.$disconnect());

const SECRET_NOTE = "來源備註-機密甲";
const SECRET_BRAND = "機密品牌乙";
const publicMetric = { name: "觸及", value: "+804", period: "2026 上半年", basis: "平台後台", sourceNote: SECRET_NOTE, public: true };
const hiddenMetric = { ...publicMetric, name: "機密指標丙", public: false };

let industryId: string;
beforeEach(async () => {
  await truncateAll(db);
  industryId = (await db.industry.create({ data: { id: "cindustry0001", slug: "medical", name: "醫療服務" } })).id;
});

const input = (patch: Record<string, unknown> = {}) => ({
  slug: "demo", title: "正式案例", excerpt: "摘要", content: "<p>內文</p>", type: "CASE" as const,
  status: "DRAFT" as const, industryId, metrics: [publicMetric, hiddenMetric], brandName: SECRET_BRAND, ...patch,
});

/** 直接寫入資料庫，模擬不符發布條件的既有草稿。 */
const draft = (slug: string, patch: Record<string, unknown> = {}) => db.post.create({ data: {
  slug, title: "案例", excerpt: "摘要", content: "內文", type: "CASE", status: "DRAFT", ...patch,
} });

const stored = (slug: string) => db.post.findUniqueOrThrow({ where: { slug } });

describe("單篇發布", () => {
  it("沒有產業的案例不能發布或排程，草稿可以留空", async () => {
    await expect(postsUseCases.createPost(input({ status: "PUBLISHED", industryId: null }))).rejects.toThrow("產業");
    expect(await db.post.count()).toBe(0);

    const { id } = await postsUseCases.createPost(input({ industryId: null }));
    for (const status of ["PUBLISHED", "SCHEDULED"]) {
      await expect(editPost(id, input({ status, industryId: null }))).rejects.toThrow("產業");
    }
    expect(await stored("demo")).toMatchObject({ status: "DRAFT" });
  });

  it("範例標記與沒有任何期間的公開指標會被拒絕，口徑可留空", async () => {
    await expect(postsUseCases.createPost(input({ status: "PUBLISHED", title: "【範例】診所" }))).rejects.toThrow("【範例】");
    await expect(postsUseCases.createPost(input({ status: "PUBLISHED", metrics: [{ ...publicMetric, period: "" }] }))).rejects.toThrow("統計期間");
    await expect(postsUseCases.createPost(input({ status: "PUBLISHED", metrics: [{ ...publicMetric, basis: "" }] }))).resolves.toBeTruthy();
  });

  it("停用或已刪除的產業不能新選，已使用的案例可繼續儲存", async () => {
    const { id } = await postsUseCases.createPost(input({ status: "PUBLISHED" }));
    await db.industry.update({ where: { id: industryId }, data: { enabled: false } });

    await expect(postsUseCases.createPost(input({ slug: "another" }))).rejects.toThrow("產業");
    const published = await postsUseCases.getReadablePostBySlug({ slug: "demo", allowDraft: false });
    expect(published?.caseInfo?.industry?.name).toBe("醫療服務");
    await expect(editPost(id, input({ status: "PUBLISHED", title: "改標題" })))
      .resolves.toMatchObject({ ok: true });
  });

  it("切換成文章再切回案例，已填資料保留", async () => {
    const { id } = await postsUseCases.createPost(input());
    const { industryId: _industry, metrics: _metrics, brandName: _brand, ...article } = input({ type: "ARTICLE" });
    await editPost(id, article);

    expect(await stored("demo")).toMatchObject({ type: "ARTICLE", industryId, brandName: SECRET_BRAND });
    expect((await stored("demo")).metrics).toHaveLength(2);
  });
});

describe("產業已刪除或未選", () => {
  it.each([
    ["ARTICLE", "PUBLISHED"],
    ["ARTICLE", "DRAFT"],
  ] as const)("%s（%s）轉為發布的案例不可沿用已刪除的產業", async (type, status) => {
    const { id } = await postsUseCases.createPost(input({ type, status }));
    await db.industry.update({ where: { id: industryId }, data: { deletedAt: new Date() } });

    await expect(editPost(id, input({ status: "PUBLISHED" })))
      .rejects.toMatchObject({ message: expect.stringContaining("改選"), code: "CASE_INDUSTRY_REQUIRED" });
  });

  it("原本就是已發布案例時可沿用", async () => {
    const { id } = await postsUseCases.createPost(input({ status: "PUBLISHED" }));
    await db.industry.update({ where: { id: industryId }, data: { deletedAt: new Date() } });

    await expect(editPost(id, input({ status: "PUBLISHED" }))).resolves.toMatchObject({ ok: true });
  });

  it("已發布且沒有產業的既有案例，儲存時須先選產業", async () => {
    const legacy = await draft("legacy", { status: "PUBLISHED" });

    await expect(editPost(legacy.id, input({ slug: "legacy", status: "PUBLISHED", industryId: null })))
      .rejects.toMatchObject({ message: "請先選擇產業，才能儲存已發布的案例", code: "CASE_INDUSTRY_REQUIRED" });
    await expect(editPost(legacy.id, input({ slug: "legacy", status: "PUBLISHED" })))
      .resolves.toMatchObject({ ok: true });
  });
});

describe("批次發布", () => {
  it("發布後提醒檢查匿名案例，並列出品牌名稱出現的位置", async () => {
    const post = await draft("named", { industryId, brandName: SECRET_BRAND, excerpt: `與${SECRET_BRAND}合作` });
    const covered = await draft("covered", { industryId, brandName: SECRET_BRAND, coverImageAlt: `${SECRET_BRAND}門市`,
      metrics: [{ ...publicMetric, name: `${SECRET_BRAND}觸及` }] });
    const unnamed = await draft("unnamed", { industryId });
    const open = await draft("open", { industryId, brandName: SECRET_BRAND, brandPublic: true, excerpt: SECRET_BRAND });

    const { results, count } = await postsUseCases.batchPostAction({ action: "publish", postIds: [post.id, covered.id, open.id, unnamed.id] });

    expect(count).toBe(4);
    expect(results[0].warning).toMatch(/品牌名稱：摘要/);
    expect(results[3].warning).toContain("請檢查標題、內文與圖片是否出現客戶名稱");
    expect(results[1].warning).toMatch(/封面替代文字.*公開指標/);
    expect(results[2].warning).toBeUndefined();
    expect(JSON.stringify(results)).not.toContain(SECRET_BRAND);
  });

  it("只擋下不符的案例，其他照常發布", async () => {
    const noIndustry = await draft("no-industry");
    const sample = await draft("sample", { title: "【範例】案例", industryId });
    const ready = await draft("ready", { industryId });
    const article = await draft("article", { type: "ARTICLE" });

    const result = await postsUseCases.batchPostAction({ action: "publish", postIds: [noIndustry.id, sample.id, ready.id, article.id] });

    expect(result.count).toBe(2);
    expect(result.results.map(({ ok, error }) => [ok, error])).toEqual([[false, "blocked"], [false, "blocked"], [true, undefined], [true, undefined]]);
    expect(result.results[0].reason).toContain("產業");
    expect(result.results[1].reason).toContain("【範例】");
    expect((await stored("no-industry")).status).toBe("DRAFT");
    expect((await stored("sample")).status).toBe("DRAFT");
  });
});

describe("排程發布", () => {
  const due = { status: "SCHEDULED" as const, publishedAt: new Date(Date.now() - 1000) };

  it("不符者不發布並留下原因，不影響其他文章", async () => {
    await draft("blocked", due);
    await draft("empty", { ...due, type: "ARTICLE", content: "<p>&nbsp;</p>" });
    await draft("ready", { ...due, industryId });
    await draft("article", { ...due, type: "ARTICLE" });
    await draft("sample", { ...due, industryId, title: "【範例】案例" });

    const result = await postsUseCases.publishScheduledPosts();
    expect((await stored("empty")).publishBlockedReason).toContain("內容");
    expect((await stored("sample")).publishBlockedReason).toContain("【範例】");

    expect(result.published.map(({ slug }) => slug).sort()).toEqual(["article", "ready"]);
    const blocked = await stored("blocked");
    expect(blocked.status).toBe("SCHEDULED");
    expect(blocked.publishBlockedReason).toContain("產業");
  });

  it("重複執行不變動更新時間，儲存文章後清除原因", async () => {
    const post = await draft("blocked", due);
    await postsUseCases.publishScheduledPosts();
    await postsUseCases.publishScheduledPosts();
    expect((await stored("blocked")).updatedAt).toEqual(post.updatedAt);

    await editPost(post.id, input({ slug: "blocked" }));
    expect((await stored("blocked")).publishBlockedReason).toBeNull();
  });
});

describe("匯入", () => {
  const file = (patch: Record<string, unknown> = {}) => ({
    slug: "imported", title: "匯入案例", excerpt: "摘要", content: "內文", type: "CASE", status: "PUBLISHED",
    industry: "medical", metrics: [publicMetric], brandName: SECRET_BRAND, brandPublic: false, ...patch,
  });

  it.each([
    ["沒有產業", { industry: null }, "產業"],
    ["範例標記", { title: "【範例】案例" }, "【範例】"],
    ["找不到產業", { industry: "unknown", status: "DRAFT" }, "unknown"],
  ])("%s時回報該篇錯誤，不建立文章或產業", async (_name, patch, message) => {
    const result = await postsUseCases.importPosts({ posts: [file(patch), file({ slug: "ok" })] });

    expect(result.created).toBe(1);
    expect(result.errors).toEqual([expect.stringContaining(message)]);
    expect((await db.post.findMany()).map(({ slug }) => slug)).toEqual(["ok"]);
    expect(await db.industry.count()).toBe(1);
  });

  it("匯出再匯入，產業、指標、品牌名稱與公開狀態不變", async () => {
    await postsUseCases.createPost(input({ brandPublic: true }));
    const [exported] = await postsUseCases.exportPosts({});
    expect(exported).toMatchObject({ industry: "medical", brandName: SECRET_BRAND, brandPublic: true });
    expect(exported.metrics).toEqual([publicMetric, hiddenMetric]);
    await truncateAll(db);
    await db.industry.create({ data: { id: "cindustry0002", slug: "medical", name: "改過名稱" } });

    const { categories: _categories, tags: _tags, createdAt: _created, updatedAt: _updated, ...restored } = exported;
    const result = await postsUseCases.importPosts({ posts: [{ ...restored, publishedAt: null }] });

    expect(result.errors).toEqual([]);
    expect(await stored("demo")).toMatchObject({ industryId: "cindustry0002", brandName: SECRET_BRAND, brandPublic: true, metrics: exported.metrics });
  });

  it("舊匯出檔沒有案例欄位：覆寫時保留原值", async () => {
    await postsUseCases.createPost(input());
    const { industry: _i, metrics: _m, brandName: _b, brandPublic: _p, ...legacy } = file({ slug: "demo", status: "DRAFT" });

    const result = await postsUseCases.importPosts({ posts: [legacy], mode: "overwrite" });

    expect(result.errors).toEqual([]);
    expect(await stored("demo")).toMatchObject({ title: "匯入案例", industryId, brandName: SECRET_BRAND });
    expect((await stored("demo")).metrics).toHaveLength(2);
  });

  it.each([
    ["匯出檔標為公開", {}],
    ["只帶公開選項、省略名稱", { brandName: undefined }],
  ])("覆寫既有案例不把不公開改為公開：%s", async (_name, patch) => {
    await postsUseCases.createPost(input({ metrics: [{ ...publicMetric, public: false }] }));

    const result = await postsUseCases.importPosts({
      posts: [file({ slug: "demo", status: "DRAFT", brandPublic: true, ...patch })], mode: "overwrite",
    });

    expect(result).toMatchObject({ updated: 1, errors: [] });
    expect(result.notices).toEqual([expect.stringMatching(/demo.*品牌名稱.*指標「觸及」.*不公開/)]);
    expect(await stored("demo")).toMatchObject({ brandName: SECRET_BRAND, brandPublic: false, metrics: [{ ...publicMetric, public: false }] });
  });

  it.each([
    ["匯入檔為已發布時，公開內容立刻更新", "PUBLISHED" as const],
    ["匯入檔為草稿時，文章下架", "DRAFT" as const],
  ])("覆寫公開文章並保存版本：%s", async (_name, status) => {
    const publishedAt = "2026-01-01T00:00:00.000Z";
    const article = { slug: "demo", title: "原標題", excerpt: "摘要", content: "<p>原內容</p>" };
    const { id } = await postsUseCases.createPost({ ...article, status: "PUBLISHED", publishedAt: new Date(publishedAt) });
    const before = await stored("demo");

    const result = await postsUseCases.importPosts({
      posts: [{ ...article, title: "匯入標題", content: "<p>匯入內容</p>", status, publishedAt }], mode: "overwrite",
    });

    expect(result).toMatchObject({ updated: 1, errors: [] });
    const after = await stored("demo");
    expect(after).toMatchObject({ title: "匯入標題", content: "<p>匯入內容</p>", status });
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    const read = await postsUseCases.getReadablePostBySlug({ slug: "demo", allowDraft: false });
    if (status === "PUBLISHED") expect(read).toMatchObject({ title: "匯入標題", content: "<p>匯入內容</p>" });
    else expect(read).toBeNull();
    expect(await db.postVersion.findMany({ where: { postId: id } })).toMatchObject([{ title: "原標題", content: "<p>原內容</p>" }]);
  });

  it("新建案例照匯出檔保留公開狀態", async () => {
    const result = await postsUseCases.importPosts({ posts: [file({ brandPublic: true, status: "DRAFT" })] });

    expect(result).toMatchObject({ created: 1, notices: [] });
    expect(await stored("imported")).toMatchObject({ brandPublic: true, metrics: [publicMetric] });
  });

  it("產業代稱等於該篇目前的產業時沿用，即使已刪除", async () => {
    await postsUseCases.createPost(input());
    await db.industry.update({ where: { id: industryId }, data: { deletedAt: new Date() } });

    const result = await postsUseCases.importPosts({ posts: [file({ slug: "demo", status: "DRAFT" })], mode: "overwrite" });

    expect(result.errors).toEqual([]);
    expect((await stored("demo")).industryId).toBe(industryId);
    const other = await postsUseCases.importPosts({ posts: [file({ slug: "another", status: "DRAFT" })] });
    expect(other.errors).toEqual([expect.stringContaining("產業不存在或已刪除，請先建立或還原")]);
  });

  it.each(["skip", "overwrite"] as const)("代稱曾屬於改名過的案例時，新建不公開任何內容（%s）", async (mode) => {
    const { id } = await postsUseCases.createPost(input());
    await editPost(id, input({ slug: "renamed" }));
    const original = await stored("renamed");

    const result = await postsUseCases.importPosts({ posts: [file({ slug: "demo", status: "DRAFT", brandPublic: true })], mode });

    expect(result).toMatchObject({ created: 1, errors: [] });
    expect(result.notices).toEqual([expect.stringMatching(/demo.*改名過的案例.*品牌名稱.*指標「觸及」/)]);
    expect(await stored("demo")).toMatchObject({ brandName: SECRET_BRAND, brandPublic: false, metrics: [{ ...publicMetric, public: false }] });
    expect(await stored("renamed")).toEqual(original);
  });

  it("代稱曾屬於改名過的文章時，照匯出檔保留", async () => {
    const article = input({ type: "ARTICLE" });
    const { id } = await postsUseCases.createPost(article);
    await editPost(id, { ...article, slug: "renamed" });

    const result = await postsUseCases.importPosts({ posts: [file({ slug: "demo", status: "DRAFT", brandPublic: true })] });

    expect(result.notices).toEqual([]);
    expect(await stored("demo")).toMatchObject({ brandPublic: true, metrics: [publicMetric] });
  });

  it("目前指標有無法讀取的項目時，覆寫不寫入指標並提醒", async () => {
    await postsUseCases.createPost(input());
    const raw = [publicMetric, { name: 1 }];
    await db.post.update({ where: { slug: "demo" }, data: { metrics: raw } });

    const result = await postsUseCases.importPosts({ posts: [file({ slug: "demo", status: "DRAFT", metrics: [hiddenMetric] })], mode: "overwrite" });

    expect(result).toMatchObject({ updated: 1, errors: [] });
    expect(result.notices).toEqual([expect.stringMatching(/demo.*無法讀取.*指標未變更/)]);
    expect((await stored("demo")).metrics).toEqual(raw);
  });

  it("匯入已發布的匿名案例時列出與批次發布相同的提醒；草稿、文章與公開品牌名稱者不列", async () => {
    const reminder = "請檢查標題、內文與圖片是否出現客戶名稱";
    const posts = [
      file({ slug: "anonymous" }), file({ slug: "unnamed", brandName: null }),
      file({ slug: "scheduled", status: "SCHEDULED", publishedAt: new Date(Date.now() + 86_400_000).toISOString() }),
      file({ slug: "draft", status: "DRAFT" }), file({ slug: "article", type: "ARTICLE" }), file({ slug: "open", brandPublic: true }),
    ];
    const batch = await draft("batch", { industryId });
    const { results } = await postsUseCases.batchPostAction({ action: "publish", postIds: [batch.id] });

    const result = await postsUseCases.importPosts({ posts });

    expect(result).toMatchObject({ created: 6, errors: [] });
    expect(results[0].warning).toContain(reminder);
    expect(result.notices).toEqual(["anonymous", "unnamed", "scheduled"].map((slug) => `${slug}：${results[0].warning}`));
    const again = await postsUseCases.importPosts({ posts: [posts[0]], mode: "overwrite" });
    expect(again.notices).toEqual([`anonymous：${results[0].warning}`]);
  });

  it("列出內容含未公開品牌名稱的篇目，仍然匯入", async () => {
    const result = await postsUseCases.importPosts({ posts: [file({ excerpt: `與${SECRET_BRAND}合作` })] });

    expect(result.created).toBe(1);
    expect(result.notices).toEqual([expect.stringMatching(/imported.*出現品牌名稱：摘要/)]);
    expect(result.notices.join()).not.toContain(SECRET_BRAND);
  });
});

describe("版本還原", () => {
  it("一併還原產業、指標與品牌名稱；已撤下的指標不重新公開", async () => {
    const other = await db.industry.create({ data: { id: "cindustry0003", slug: "travel", name: "旅遊服務" } });
    const { id } = await postsUseCases.createPost(input());
    await editPost(id, input({ industryId: other.id, metrics: [], brandName: null, brandPublic: false }));
    const [version] = await db.postVersion.findMany({ where: { postId: id } });

    await postsUseCases.restorePostVersion(id, version.id);

    expect(await stored("demo")).toMatchObject({
      industryId, brandName: SECRET_BRAND, metrics: [{ ...publicMetric, public: false }, hiddenMetric],
    });
  });

  /** 先公開品牌與指標，再改成指定的現況，然後還原回公開時的版本。 */
  async function restoreAfter(change: Record<string, unknown>) {
    const open = { brandPublic: true, metrics: [publicMetric] };
    const { id } = await postsUseCases.createPost(input(open));
    await editPost(id, input({ ...open, ...change }));
    const [version] = await db.postVersion.findMany({ where: { postId: id } });
    await postsUseCases.restorePostVersion(id, version.id);
    return stored("demo");
  }

  it("已撤回公開的品牌名稱與指標，還原後維持不公開", async () => {
    const after = await restoreAfter({ brandPublic: false, metrics: [{ ...publicMetric, public: false }] });

    expect(after.brandPublic).toBe(false);
    expect(after.metrics).toEqual([{ ...publicMetric, public: false }]);
  });

  it("目前仍公開且內容相同者維持公開", async () => {
    const after = await restoreAfter({ title: "只改標題", metrics: [{ ...publicMetric, sourceNote: "備註改了" }] });

    expect(after.brandPublic).toBe(true);
    expect(after.metrics).toEqual([publicMetric]);
  });

  it("名稱或指標內容不同時，即使目前公開也改為不公開", async () => {
    const after = await restoreAfter({ brandName: "另一個品牌", metrics: [{ ...publicMetric, value: "+1" }] });

    expect(after).toMatchObject({ brandName: SECRET_BRAND, brandPublic: false, metrics: [{ ...publicMetric, public: false }] });
  });

  it("目前指標有無法讀取的項目時，還原不寫入指標並提醒", async () => {
    const { id } = await postsUseCases.createPost(input());
    await editPost(id, input({ metrics: [hiddenMetric] }));
    const [version] = await db.postVersion.findMany({ where: { postId: id } });
    const raw = [hiddenMetric, { name: 1 }];
    await db.post.update({ where: { id }, data: { metrics: raw } });

    const result = await postsUseCases.restorePostVersion(id, version.id);

    expect(result).toMatchObject({ ok: true, warnings: [expect.stringMatching(/無法讀取.*指標未變更/)] });
    expect((await stored("demo")).metrics).toEqual(raw);
  });

  it("還原後內容含未公開的品牌名稱時回傳提醒", async () => {
    const { id } = await postsUseCases.createPost(input({ excerpt: `與${SECRET_BRAND}合作` }));
    await editPost(id, input());
    const [version] = await db.postVersion.findMany({ where: { postId: id } });

    const result = await postsUseCases.restorePostVersion(id, version.id);

    expect(result).toMatchObject({ ok: true, warnings: [expect.stringMatching(/未公開的品牌名稱.*摘要/)] });
    expect(JSON.stringify(result)).not.toContain(SECRET_BRAND);
  });

  it("舊版本沒有案例欄位時保留目前值", async () => {
    const { id } = await postsUseCases.createPost(input());
    const version = await db.postVersion.create({ data: { postId: id, title: "舊版", excerpt: "摘要", content: "內文" } });

    await postsUseCases.restorePostVersion(id, version.id);

    expect(await stored("demo")).toMatchObject({ title: "舊版", industryId, brandName: SECRET_BRAND });
  });

  it("已發布的案例還原成不符條件的版本時先存為變更，發布時才擋下", async () => {
    const { id } = await postsUseCases.createPost(input({ status: "PUBLISHED" }));
    const version = await db.postVersion.create({ data: { postId: id, title: "【範例】舊版", excerpt: "摘要", content: "內文" } });

    await postDraftUseCases.restoreVersion(id, version.id, { draftRevision: 0 }, null);
    const { revision } = (await postDraftUseCases.get(id))!;
    await expect(postDraftUseCases.publish(id, { revision }, null)).rejects.toThrow("【範例】");
    expect((await stored("demo")).title).toBe("正式案例");
  });

  it("已發布的案例還原時，已撤回公開的品牌與指標維持不公開；已刪除的產業擋下發布", async () => {
    const open = { brandPublic: true, metrics: [publicMetric], status: "PUBLISHED" };
    const other = await db.industry.create({ data: { id: "cindustry0003", slug: "travel", name: "旅遊服務" } });
    const { id } = await postsUseCases.createPost(input(open));
    await editPost(id, input({ ...open, industryId: other.id, brandPublic: false, metrics: [{ ...publicMetric, public: false }] }));
    const [version] = await db.postVersion.findMany({ where: { postId: id } });
    await db.industry.update({ where: { id: industryId }, data: { deletedAt: new Date() } });

    await postDraftUseCases.restoreVersion(id, version.id, { draftRevision: 0 }, null);

    const draft = (await postDraftUseCases.get(id))!;
    expect(draft.content).toMatchObject({ industryId, brandPublic: false, metrics: [{ ...publicMetric, public: false }] });
    await expect(postDraftUseCases.publish(id, { revision: draft.revision }, null)).rejects.toThrow("產業");
  });
});

describe("公開讀取", () => {
  it("公開查詢結果不含未公開指標、來源備註與未公開品牌名稱", async () => {
    await postsUseCases.createPost(input({ status: "PUBLISHED" }));
    const bySlug = await postsUseCases.getReadablePostBySlug({ slug: "demo", allowDraft: false });
    const results = [
      bySlug,
      await postsUseCases.listPublishedPosts(),
      await postsUseCases.listPublishedPostsPaginated({ page: 1, pageSize: 10, type: "CASE" }),
    ];

    expect(bySlug?.caseInfo).toEqual({
      industry: { name: "醫療服務", slug: "medical" },
      metrics: [{ name: "觸及", value: "+804", period: "2026 上半年", basis: "平台後台" }],
      brandName: null,
      cover: null,
      ownCover: false,
      period: null,
    });
    const serialized = JSON.stringify(results);
    for (const secret of [SECRET_NOTE, SECRET_BRAND, "機密指標丙"]) expect(serialized).not.toContain(secret);
    expect(serialized).not.toMatch(/sourceNote|brandPublic|publishBlockedReason/);
  });

  it("依產業篩選，只列出有公開案例的產業", async () => {
    const travel = await db.industry.create({ data: { id: "cindustry0004", slug: "travel", name: "旅遊服務", sortOrder: 1 } });
    await db.industry.create({ data: { id: "cindustry0005", slug: "empty", name: "沒有案例" } });
    await draft("medical-case", { industryId, status: "PUBLISHED" });
    await draft("travel-case", { industryId: travel.id, status: "PUBLISHED" });
    await draft("draft-case", { industryId: "cindustry0005" });

    const filtered = await postsUseCases.listPublishedPostsPaginated({ page: 1, pageSize: 10, type: "CASE", industrySlug: "travel" });

    expect(filtered.data.map(({ slug }) => slug)).toEqual(["travel-case"]);
    expect(await postsUseCases.listPublicIndustries()).toEqual([
      { name: "醫療服務", slug: "medical" }, { name: "旅遊服務", slug: "travel" },
    ]);
  });
});
