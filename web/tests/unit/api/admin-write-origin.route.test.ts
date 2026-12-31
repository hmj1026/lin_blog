import { beforeEach, describe, expect, it, vi } from "vitest";

const writes = vi.hoisted(() => ({
  posts: {
    createCategory: vi.fn(), updateCategory: vi.fn(), removeCategory: vi.fn(), mergeCategory: vi.fn(),
    undoCategoryMerge: vi.fn(), restoreCategory: vi.fn(),
    createTag: vi.fn(), updateTag: vi.fn(), removeTag: vi.fn(), mergeTag: vi.fn(), undoTagMerge: vi.fn(), restoreTag: vi.fn(),
    createPost: vi.fn(), updatePostWithVersion: vi.fn(), updatePost: vi.fn(), restorePost: vi.fn(), removePost: vi.fn(),
    restorePostVersion: vi.fn(), batchPostAction: vi.fn(), withdraw: vi.fn(),
  },
  admin: {
    createRole: vi.fn(), updateRoleWithAudit: vi.fn(), softDeleteRole: vi.fn(),
    createUser: vi.fn(), updateUserWithAudit: vi.fn(), softDeleteUser: vi.fn(),
  },
  pageDrafts: { publishDirect: vi.fn() },
  settings: { updateDefault: vi.fn(), updateAboutContent: vi.fn() },
}));
const session = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("@/lib/auth", () => session);
vi.mock("@/modules/posts", () => ({ postsUseCases: writes.posts, postDraftUseCases: writes.posts, isReadablePost: vi.fn(), isVisibleCategory: vi.fn() }));
vi.mock("@/modules/security-admin", () => ({ securityAdminUseCases: writes.admin }));
vi.mock("@/modules/security-admin/presentation/dto", () => ({ toRoleDto: (role: unknown) => role, toPermissionDto: vi.fn(), toUserAdminRowDto: (user: unknown) => user }));
vi.mock("@/modules/page-drafts", () => ({ pageDraftUseCases: writes.pageDrafts }));
vi.mock("@/modules/site-settings", () => ({ siteSettingsUseCases: writes.settings }));
vi.mock("@/lib/server-queries", () => ({ postsQueries: {}, securityAdminQueries: {}, sitePagesQueries: { getCollaboration: async () => ({}) }, siteSettingsQueries: {} }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn(), changedFieldNames: () => [] }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));
vi.mock("@/lib/server/revision-context", () => ({ revisionContext: async () => ({ actorId: "u1" }) }));

import * as categories from "@/app/api/categories/route";
import * as category from "@/app/api/categories/[id]/route";
import * as tags from "@/app/api/tags/route";
import * as tag from "@/app/api/tags/[id]/route";
import * as posts from "@/app/api/posts/route";
import * as post from "@/app/api/posts/[id]/route";
import * as version from "@/app/api/posts/[id]/versions/[versionId]/route";
import * as batch from "@/app/api/posts/batch/route";
import * as roles from "@/app/api/roles/route";
import * as role from "@/app/api/roles/[id]/route";
import * as users from "@/app/api/users/route";
import * as user from "@/app/api/users/[id]/route";
import * as collaboration from "@/app/api/site-pages/collaboration/route";
import * as about from "@/app/api/site-settings/about/route";
import * as siteSettings from "@/app/api/site-settings/route";
import * as preview from "@/app/api/content/preview/route";

const SITE = "https://blog.example.test";
const PERMISSIONS = ["admin:access", "categories:manage", "tags:manage", "posts:write", "roles:manage", "users:manage", "settings:manage", "subscribers:configure", "pages:draft"];
const NOW = new Date("2026-01-01T00:00:00Z");
const validPost = { slug: "a", title: "標題", excerpt: "摘要", content: "<p>內容</p>", status: "DRAFT" };

type Handler = (request: never, context: never) => Promise<Response>;
type Endpoint = [name: string, handler: unknown, method: string, body: unknown, write: ReturnType<typeof vi.fn> | null];

const endpoints: Endpoint[] = [
  ["categories POST", categories.POST, "POST", { name: "分類", slug: "c", showInNav: true, navOrder: 1 }, writes.posts.createCategory],
  ["categories/[id] PUT", category.PUT, "PUT", { name: "分類", slug: "c", showInNav: true, navOrder: 1 }, writes.posts.updateCategory],
  ["categories/[id] DELETE", category.DELETE, "DELETE", undefined, writes.posts.removeCategory],
  ["categories/[id] PATCH 復原", category.PATCH, "PATCH", undefined, writes.posts.restoreCategory],
  ["categories/[id] PATCH 合併", category.PATCH, "PATCH", { mergeIntoId: "2" }, writes.posts.mergeCategory],
  ["categories/[id] PATCH 撤銷合併", category.PATCH, "PATCH", { undoMerge: true }, writes.posts.undoCategoryMerge],
  ["tags POST", tags.POST, "POST", { name: "標籤", slug: "t" }, writes.posts.createTag],
  ["tags/[id] PUT", tag.PUT, "PUT", { name: "標籤", slug: "t" }, writes.posts.updateTag],
  ["tags/[id] DELETE", tag.DELETE, "DELETE", undefined, writes.posts.removeTag],
  ["tags/[id] PATCH 復原", tag.PATCH, "PATCH", undefined, writes.posts.restoreTag],
  ["tags/[id] PATCH 合併", tag.PATCH, "PATCH", { mergeIntoId: "2" }, writes.posts.mergeTag],
  ["tags/[id] PATCH 撤銷合併", tag.PATCH, "PATCH", { undoMerge: true }, writes.posts.undoTagMerge],
  ["posts POST", posts.POST, "POST", validPost, writes.posts.createPost],
  ["posts/[id] PUT", post.PUT, "PUT", validPost, writes.posts.updatePostWithVersion],
  ["posts/[id] PATCH", post.PATCH, "PATCH", { restore: true }, writes.posts.restorePost],
  ["posts/[id] DELETE", post.DELETE, "DELETE", undefined, writes.posts.removePost],
  ["posts/[id]/versions/[versionId] POST", version.POST, "POST", undefined, writes.posts.restorePostVersion],
  ["posts/batch POST", batch.POST, "POST", { action: "draft", postIds: ["1"] }, writes.posts.withdraw],
  ["roles POST", roles.POST, "POST", { key: "k", name: "角色" }, writes.admin.createRole],
  ["roles/[id] PUT", role.PUT, "PUT", { name: "角色" }, writes.admin.updateRoleWithAudit],
  ["roles/[id] DELETE", role.DELETE, "DELETE", undefined, writes.admin.softDeleteRole],
  ["users POST", users.POST, "POST", { email: "a@example.test" }, writes.admin.createUser],
  ["users/[id] PUT", user.PUT, "PUT", { name: "名稱" }, writes.admin.updateUserWithAudit],
  ["users/[id] DELETE", user.DELETE, "DELETE", undefined, writes.admin.softDeleteUser],
  ["site-pages/collaboration PUT", collaboration.PUT, "PUT", { title: "合作" }, writes.pageDrafts.publishDirect],
  ["site-settings/about PUT", about.PUT, "PUT", { aboutTitle: "關於" }, writes.settings.updateAboutContent],
  ["site-settings PUT", siteSettings.PUT, "PUT", { siteName: "站名" }, writes.settings.updateDefault],
  ["content/preview POST", preview.POST, "POST", { html: "<p>預覽</p>" }, null],
];

const allWrites = Object.values(writes).flatMap((group) => Object.values(group));

function call(handler: unknown, method: string, body: unknown, origin?: string) {
  const request = new Request(`${SITE}/api/test`, {
    method,
    headers: origin === undefined ? {} : { origin },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (handler as Handler)(request as never, { params: Promise.resolve({ id: "1", versionId: "v1" }) } as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
  session.getSession.mockResolvedValue({ user: { id: "u1", roleId: "r1", permissions: PERMISSIONS } });
  for (const write of allWrites) write.mockResolvedValue({ id: "1" });
  writes.posts.createPost.mockResolvedValue({ id: "1", changes: [] });
  writes.posts.updatePostWithVersion.mockResolvedValue({ ok: true, id: "1", updatedAt: NOW, changes: [] });
  writes.posts.restorePostVersion.mockResolvedValue({ ok: true });
  writes.admin.updateRoleWithAudit.mockResolvedValue({ role: { id: "1" }, summary: {} });
  writes.admin.updateUserWithAudit.mockResolvedValue({ user: { id: "1" }, summary: {} });
  writes.posts.withdraw.mockResolvedValue({ count: 1, results: [] });
  writes.posts.mergeCategory.mockResolvedValue({ movedPosts: 0 });
  writes.posts.mergeTag.mockResolvedValue({ movedPosts: 0 });
});

describe.each(endpoints)("後台寫入同源檢查：%s", (_name, handler, method, body, write) => {
  it.each([
    ["缺少 Origin", undefined],
    ["Origin 為 null", "null"],
    ["兄弟子網域", "https://evil.example.test"],
  ])("%s 回 403 且不寫入", async (_case, origin) => {
    const response = await call(handler, method, body, origin);

    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    for (const mock of allWrites) expect(mock).not.toHaveBeenCalled();
  });

  it("正確來源照常處理", async () => {
    const response = await call(handler, method, body, SITE);

    expect(response.status).toBeLessThan(300);
    if (write) expect(write).toHaveBeenCalledTimes(1);
  });

  it("未登入時先回 401，不因來源不符改變結果", async () => {
    session.getSession.mockResolvedValue(null);

    const response = await call(handler, method, body);

    expect(response.status).toBe(401);
    for (const mock of allWrites) expect(mock).not.toHaveBeenCalled();
  });
});
