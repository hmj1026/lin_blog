import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const db = createTestPrismaClient();
beforeEach(() => truncateAll(db));
afterAll(() => db.$disconnect());

const publishedAt = new Date("2026-01-01T00:00:00Z");
const createPost = (slug: string, patch: Record<string, unknown> = {}) => db.post.create({ data: {
  slug, title: `標題-${slug}`, excerpt: "摘要", content: "<p>內文</p>", status: "PUBLISHED", publishedAt, ...patch,
} });
const stored = (id: string) => db.post.findUniqueOrThrow({ where: { id } });
const read = (slug: string) => postsUseCases.getReadablePostBySlug({ slug, allowDraft: false });
const notApplicable = (id: string) => ({ id, ok: false, error: "not-applicable" });

describe("批次操作（資料庫）", () => {
  // 目前行為：批次設為草稿只改狀態。之後有未發布變更的文章會併入內容並保存版本。
  it("設為草稿只影響已發布文章，內容與發布時間保留，不建版本", async () => {
    const published = await createPost("published");
    const draft = await createPost("draft", { status: "DRAFT" });
    const scheduled = await createPost("scheduled", { status: "SCHEDULED" });
    const trashed = await createPost("trashed", { deletedAt: new Date() });

    const result = await postsUseCases.batchPostAction({ action: "draft", postIds: [published.id, draft.id, scheduled.id, trashed.id] });

    expect(result).toEqual({ count: 1, results: [
      { id: published.id, ok: true }, notApplicable(draft.id), notApplicable(scheduled.id), notApplicable(trashed.id),
    ] });
    const { updatedAt: _before, status: _status, ...content } = published;
    expect(await stored(published.id)).toMatchObject({ ...content, status: "DRAFT" });
    expect(await stored(draft.id)).toEqual(draft);
    expect(await stored(scheduled.id)).toEqual(scheduled);
    expect(await stored(trashed.id)).toEqual(trashed);
    expect(await read("published")).toBeNull();
    expect(await db.postVersion.count()).toBe(0);
  });

  it("批次刪除只標記刪除時間，內容與狀態保留，不建版本", async () => {
    const published = await createPost("published");
    const trashed = await createPost("trashed", { deletedAt: publishedAt });

    const result = await postsUseCases.batchPostAction({ action: "delete", postIds: [published.id, trashed.id] });

    expect(result).toEqual({ count: 1, results: [{ id: published.id, ok: true }, notApplicable(trashed.id)] });
    const { updatedAt: _before, deletedAt: _deleted, ...content } = published;
    const after = await stored(published.id);
    expect(after).toMatchObject(content);
    expect(after.deletedAt).toBeInstanceOf(Date);
    expect(await stored(trashed.id)).toEqual(trashed);
    expect(await read("published")).toBeNull();
    expect(await db.postVersion.count()).toBe(0);
  });

  it("已發布文章軟刪除再還原後回到公開，內容與狀態不變，更新時間改變", async () => {
    const { id } = await createPost("published", { updatedAt: publishedAt });
    const original = await stored(id);

    await postsUseCases.removePost(id);
    expect(await read("published")).toBeNull();
    expect(await postsUseCases.listPublishedPosts()).toEqual([]);
    await postsUseCases.restorePost(id);

    const { updatedAt, ...content } = original;
    const restored = await stored(id);
    expect(restored).toMatchObject({ ...content, deletedAt: null });
    expect(restored.updatedAt.getTime()).toBeGreaterThan(updatedAt.getTime());
    expect(await read("published")).toMatchObject({ title: "標題-published", content: "<p>內文</p>" });
    expect((await postsUseCases.listPublishedPosts()).map(({ slug }) => slug)).toEqual(["published"]);
    expect(await db.postVersion.count()).toBe(0);
  });
});
