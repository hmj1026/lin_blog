import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as createPost } from "@/app/api/posts/route";
import { PUT as updatePost } from "@/app/api/posts/[id]/route";
import { POST as importPosts } from "@/app/api/posts/import/route";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { postsUseCases } from "@/modules/posts";
import { Request } from "./helpers/same-origin-request";

vi.mock("@/lib/api-utils", async (original) => ({
  ...await original<typeof import("@/lib/api-utils")>(), requirePermission: async () => null,
}));
vi.mock("@/lib/auth", () => ({ getSession: async () => ({ user: { id: "actor-1" } }) }));
vi.mock("@/lib/server/revision-context", () => ({ revisionContext: async () => ({ actorId: "actor-1" }) }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({ postsQueries: {}, siteSettingsQueries: {} }));
vi.mock("@/modules/posts", () => ({
  postsUseCases: { createPost: vi.fn(), updatePostWithVersion: vi.fn(), importPosts: vi.fn() },
  isReadablePost: vi.fn(), isVisibleCategory: vi.fn(),
}));

const post = { slug: "a", title: "秘密標題", excerpt: "摘要", content: "<p>秘密內文</p>", status: "PUBLISHED" };
const published = { action: "post.published" as const, summary: { scope: "ARTICLE", toStatus: "PUBLISHED" } };
const send = (method: string, body: object) => new Request("http://localhost/api/posts", { method, body: JSON.stringify(body) });

describe("發布類紀錄", () => {
  // 紀錄寫入失敗時主要操作仍成功
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(recordAuditEventSafely).mockResolvedValue(false);
  });

  it("新增與更新：每項改變各記一筆，回應不含內部欄位", async () => {
    vi.mocked(postsUseCases.createPost).mockResolvedValue({ id: "p1", changes: [published] });
    const created = await createPost(send("POST", post));
    expect(created.status).toBe(201);
    expect((await created.json()).data).toEqual({ id: "p1" });

    const renamed = { action: "post.slug_changed" as const, summary: { scope: "ARTICLE" } };
    const [updatedAt, publishedAt] = [new Date(2), new Date(1)];
    vi.mocked(postsUseCases.updatePostWithVersion).mockResolvedValue({ ok: true, id: "p1", updatedAt, publishedAt, affectsPublic: true, isPublic: true, changes: [renamed] });
    const updated = await updatePost(send("PUT", post), { params: Promise.resolve({ id: "p1" }) });
    expect((await updated.json()).data).toEqual({ id: "p1", updatedAt: updatedAt.toISOString(), publishedAt: publishedAt.toISOString(), isPublic: true });

    expect(vi.mocked(recordAuditEventSafely).mock.calls).toEqual([
      [{ ...published, resourceType: "post", resourceId: "p1" }], [{ ...renamed, resourceType: "post", resourceId: "p1" }],
    ]);
    expect(JSON.stringify(vi.mocked(recordAuditEventSafely).mock.calls)).not.toContain("秘密");
  });

  it("略過模式的匯入也記錄新發布的文章", async () => {
    vi.mocked(postsUseCases.importPosts).mockResolvedValue({
      created: 1, updated: 0, skipped: 0, errors: [], notices: [], publicationChanges: [{ id: "p2", ...published }],
    });
    const response = await importPosts(send("POST", { posts: [post] }));
    expect((await response.json()).data).not.toHaveProperty("publicationChanges");
    expect(recordAuditEventSafely).toHaveBeenCalledExactlyOnceWith({ ...published, resourceType: "post", resourceId: "p2" });
  });
});
