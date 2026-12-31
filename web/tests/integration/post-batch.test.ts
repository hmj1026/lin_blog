import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as batch } from "@/app/api/posts/batch/route";
import { postDraftUseCases, postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

vi.mock("@/lib/auth", () => ({ getSession: async () => ({ user: { id: "u1", roleId: "r1", permissions: ["admin:access", "posts:write"] } }) }));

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
  it("設為草稿只影響已發布文章，內容與發布時間保留，不建版本", async () => {
    const published = await createPost("published");
    const draft = await createPost("draft", { status: "DRAFT" });
    const scheduled = await createPost("scheduled", { status: "SCHEDULED" });
    const trashed = await createPost("trashed", { deletedAt: new Date() });

    const result = await postDraftUseCases.withdraw([published.id, draft.id, scheduled.id, trashed.id], null);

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

  it("批次端點逐篇回報：有未發布變更的文章併入後下架，其他文章照常處理", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost");
    const role = await db.role.create({ data: { key: "editor", name: "編輯" } });
    await db.user.create({ data: { id: "u1", email: "e@example.com", password: "x", roleId: role.id } });
    const [held, other] = [await createPost("held"), await createPost("other")];
    const { slug, title, excerpt, content } = held;
    await postDraftUseCases.save(held.id, { content: { slug, title: `${title}改`, excerpt, content }, revision: 0, publicRevision: held.updatedAt.getTime() }, null);

    const response = await batch(new NextRequest("http://localhost/api/posts/batch", {
      method: "POST", headers: { origin: "http://localhost" }, body: JSON.stringify({ action: "draft", postIds: [held.id, other.id] }),
    }));

    expect((await response.json()).data).toMatchObject({ count: 2, results: [{ id: held.id, ok: true }, { id: other.id, ok: true }] });
    expect(await stored(held.id)).toMatchObject({ status: "DRAFT", title: `${title}改` });
    expect(await stored(other.id)).toMatchObject({ status: "DRAFT", title: other.title });
    expect(await db.postVersion.findMany()).toMatchObject([{ postId: held.id, title, editorId: "u1" }]);
    vi.unstubAllEnvs();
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

  it("已發布文章軟刪除再還原後回到公開，內容、狀態與更新時間都不變", async () => {
    const { id } = await createPost("published", { updatedAt: publishedAt });
    const original = await stored(id);

    await postsUseCases.removePost(id);
    expect(await read("published")).toBeNull();
    expect(await postsUseCases.listPublishedPosts()).toEqual([]);
    await postsUseCases.restorePost(id);

    expect(await stored(id)).toEqual(original);
    expect(await read("published")).toMatchObject({ title: "標題-published", content: "<p>內文</p>" });
    expect((await postsUseCases.listPublishedPosts()).map(({ slug }) => slug)).toEqual(["published"]);
    expect(await db.postVersion.count()).toBe(0);
  });
});
