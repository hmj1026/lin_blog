import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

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
      await expect(postsUseCases.updatePostWithVersion(id, input({ status, industryId: null }))).rejects.toThrow("產業");
    }
    expect(await stored("demo")).toMatchObject({ status: "DRAFT" });
  });

  it("範例標記與缺期間或口徑的公開指標會被拒絕", async () => {
    await expect(postsUseCases.createPost(input({ status: "PUBLISHED", title: "【範例】診所" }))).rejects.toThrow("【範例】");
    await expect(postsUseCases.createPost(input({ status: "PUBLISHED", metrics: [{ ...publicMetric, basis: "" }] }))).rejects.toThrow("第 1 筆");
  });

  it("停用或已刪除的產業不能新選，已使用的案例可繼續儲存", async () => {
    const { id } = await postsUseCases.createPost(input({ status: "PUBLISHED" }));
    await db.industry.update({ where: { id: industryId }, data: { enabled: false } });

    await expect(postsUseCases.createPost(input({ slug: "another" }))).rejects.toThrow("產業");
    const published = await postsUseCases.getReadablePostBySlug({ slug: "demo", allowDraft: false });
    expect(published?.caseInfo?.industry?.name).toBe("醫療服務");
    await expect(postsUseCases.updatePostWithVersion(id, input({ status: "PUBLISHED", title: "改標題" })))
      .resolves.toMatchObject({ ok: true });
  });

  it("切換成文章再切回案例，已填資料保留", async () => {
    const { id } = await postsUseCases.createPost(input());
    const { industryId: _industry, metrics: _metrics, brandName: _brand, ...article } = input({ type: "ARTICLE" });
    await postsUseCases.updatePostWithVersion(id, article);

    expect(await stored("demo")).toMatchObject({ type: "ARTICLE", industryId, brandName: SECRET_BRAND });
    expect((await stored("demo")).metrics).toHaveLength(2);
  });
});

describe("批次發布", () => {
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
    await draft("ready", { ...due, industryId });
    await draft("article", { ...due, type: "ARTICLE" });
    await draft("sample", { ...due, industryId, title: "【範例】案例" });

    const result = await postsUseCases.publishScheduledPosts();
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

    await postsUseCases.updatePostWithVersion(post.id, input({ slug: "blocked" }));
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
});

describe("版本還原", () => {
  it("一併還原產業、指標與品牌名稱", async () => {
    const other = await db.industry.create({ data: { id: "cindustry0003", slug: "travel", name: "旅遊服務" } });
    const { id } = await postsUseCases.createPost(input());
    await postsUseCases.updatePostWithVersion(id, input({ industryId: other.id, metrics: [], brandName: null, brandPublic: false }));
    const [version] = await db.postVersion.findMany({ where: { postId: id } });

    await postsUseCases.restorePostVersion(id, version.id);

    expect(await stored("demo")).toMatchObject({ industryId, brandName: SECRET_BRAND, metrics: [publicMetric, hiddenMetric] });
  });

  it("舊版本沒有案例欄位時保留目前值", async () => {
    const { id } = await postsUseCases.createPost(input());
    const version = await db.postVersion.create({ data: { postId: id, title: "舊版", excerpt: "摘要", content: "內文" } });

    await postsUseCases.restorePostVersion(id, version.id);

    expect(await stored("demo")).toMatchObject({ title: "舊版", industryId, brandName: SECRET_BRAND });
  });

  it("已發布的案例不能還原成不符條件的版本", async () => {
    const { id } = await postsUseCases.createPost(input({ status: "PUBLISHED" }));
    const version = await db.postVersion.create({ data: { postId: id, title: "【範例】舊版", excerpt: "摘要", content: "內文" } });

    await expect(postsUseCases.restorePostVersion(id, version.id)).rejects.toThrow("【範例】");
    expect((await stored("demo")).title).toBe("正式案例");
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
