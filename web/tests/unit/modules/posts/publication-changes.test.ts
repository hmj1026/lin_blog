import { beforeEach, describe, expect, it, vi } from "vitest";
import { publicationChanges } from "@/modules/posts/domain/publication-changes";
import { createPostsFixture } from "./posts.use-cases.fixtures";

const NOW = new Date("2026-12-31T00:00:00Z");
const PAST = new Date("2026-12-01T00:00:00Z");
const FUTURE = new Date("2027-01-05T00:00:00Z");
const LATER = new Date("2027-01-09T00:00:00Z");
type State = Parameters<typeof publicationChanges>[1];
const state = (status: State["status"], publishedAt: Date | null = null, slug = "a"): State => ({ status, publishedAt, slug, type: "ARTICLE" });
const actions = (before: State | null, after: State) => publicationChanges(before, after, NOW).map(({ action }) => action);

describe("公開狀態與網址的改變", () => {
  it.each<[string, State | null, State, string[]]>([
    ["新增草稿", null, state("DRAFT"), []],
    ["新增即發布", null, state("PUBLISHED"), ["post.published"]],
    ["新增即排程", null, state("SCHEDULED", FUTURE), ["post.scheduled"]],
    ["新增為已發布但時間未到", null, state("PUBLISHED", FUTURE), ["post.scheduled"]],
    ["草稿轉發布", state("DRAFT"), state("PUBLISHED", PAST), ["post.published"]],
    ["草稿轉為時間未到的已發布", state("DRAFT"), state("PUBLISHED", FUTURE), ["post.scheduled"]],
    ["改排程時間", state("SCHEDULED", FUTURE), state("SCHEDULED", LATER), ["post.scheduled"]],
    ["排程改為立即發布", state("SCHEDULED", FUTURE), state("PUBLISHED", PAST), ["post.published"]],
    ["下架", state("PUBLISHED", PAST), state("DRAFT", PAST), ["post.unpublished"]],
    ["取消排程", state("SCHEDULED", FUTURE), state("DRAFT", FUTURE), ["post.unpublished"]],
    ["公開中改為排程", state("PUBLISHED", PAST), state("SCHEDULED", FUTURE), ["post.unpublished", "post.scheduled"]],
    ["一般修改", state("PUBLISHED", PAST), state("PUBLISHED", PAST), []],
    ["改網址", state("PUBLISHED", PAST), state("PUBLISHED", PAST, "b"), ["post.slug_changed"]],
    ["發布並改網址", state("DRAFT"), state("PUBLISHED", PAST, "b"), ["post.published", "post.slug_changed"]],
  ])("%s", (_name, before, after, expected) => {
    expect(actions(before, after)).toEqual(expected);
  });

  it("摘要只含前後狀態與內容類型", () => {
    expect(publicationChanges({ ...state("DRAFT"), type: "CASE" }, { ...state("PUBLISHED", PAST, "b"), type: "CASE" }, NOW)).toEqual([
      { action: "post.published", summary: { scope: "CASE", fromStatus: "DRAFT", toStatus: "PUBLISHED" } },
      { action: "post.slug_changed", summary: { scope: "CASE" } },
    ]);
  });
});

describe("寫入流程回報改變", () => {
  const { posts, useCases } = createPostsFixture();
  const input = { slug: "a", title: "標題", excerpt: "摘要", content: "<p>內文</p>", status: "PUBLISHED" as const };
  const current = { id: "p1", slug: "a", type: "ARTICLE", status: "DRAFT", publishedAt: null, deletedAt: null, updatedAt: PAST, categories: [], tags: [] };

  beforeEach(() => {
    vi.clearAllMocks();
    posts.create.mockResolvedValue({ id: "new" });
    posts.getById.mockResolvedValue(current);
    posts.updateWithVersion.mockResolvedValue({ ok: true, id: "p1", updatedAt: NOW });
  });

  it("新增與更新", async () => {
    expect((await useCases.createPost(input)).changes.map(({ action }) => action)).toEqual(["post.published"]);
    const updated = await useCases.updatePostWithVersion("p1", { ...input, slug: "b" });
    expect(updated.ok && updated.changes.map(({ action }) => action)).toEqual(["post.published", "post.slug_changed"]);
  });

  it("匯入只回報實際寫入且公開狀態改變的文章", async () => {
    posts.getBySlug.mockImplementation(async (slug: string) => (slug === "old" ? { ...current, slug } : null));
    posts.getById.mockResolvedValue({ ...current, slug: "old" });
    const { publicationChanges: changes } = await useCases.importPosts({
      mode: "overwrite",
      posts: [{ ...input, slug: "fresh" }, { ...input, slug: "old" }, { ...input, slug: "draft", status: "DRAFT" }, { ...input, slug: "broken", content: "" }],
    });
    expect(changes.map(({ id, action }) => [id, action])).toEqual([["new", "post.published"], ["p1", "post.published"]]);
  });

  it("通過驗證但寫入失敗的文章不回報，其餘照常", async () => {
    posts.getBySlug.mockImplementation(async (slug: string) => (slug === "conflict" ? { ...current, slug } : null));
    posts.getById.mockResolvedValue({ ...current, slug: "conflict" });
    posts.updateWithVersion.mockResolvedValue({ ok: false, reason: "conflict" });
    posts.create.mockRejectedValueOnce(new Error("db down"));
    const result = await useCases.importPosts({
      mode: "overwrite",
      posts: [{ ...input, slug: "conflict" }, { ...input, slug: "rejected" }, { ...input, slug: "fresh" }],
    });
    // 確認失敗發生在寫入，而不是驗證
    expect(posts.updateWithVersion).toHaveBeenCalledTimes(1);
    expect(posts.create).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ created: 1, updated: 0 });
    expect(result.errors).toHaveLength(2);
    expect(result.publicationChanges.map(({ id, action }) => [id, action])).toEqual([["new", "post.published"]]);
  });
});
