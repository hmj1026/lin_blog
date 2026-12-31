import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, Request } from "./helpers/same-origin-request";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { postsQueries } from "@/lib/server-queries";
import { postsUseCases } from "@/modules/posts";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { maintenanceOrchestrator } from "@/modules/maintenance";
import { POST as createPost } from "@/app/api/posts/route";
import { PUT as updatePost, PATCH as patchPost, DELETE as deletePost } from "@/app/api/posts/[id]/route";
import { POST as batchPosts } from "@/app/api/posts/batch/route";
import { POST as importPosts } from "@/app/api/posts/import/route";
import { POST as restoreVersion } from "@/app/api/posts/[id]/versions/[versionId]/route";
import { POST as createCategory } from "@/app/api/categories/route";
import {
  PUT as updateCategory,
  PATCH as patchCategory,
  DELETE as deleteCategory,
} from "@/app/api/categories/[id]/route";
import { POST as createTag } from "@/app/api/tags/route";
import { PUT as updateTag, PATCH as patchTag, DELETE as deleteTag } from "@/app/api/tags/[id]/route";
import { PUT as updateSettings } from "@/app/api/site-settings/route";
import { PUT as updateAbout } from "@/app/api/site-settings/about/route";
import { PATCH as updateNewsletterSettings } from "@/app/api/admin/subscribers/settings/route";
import { GET as runCron } from "@/app/api/cron/publish-scheduled/route";

vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));
vi.mock("@/lib/api-utils", async (original) => ({
  ...(await original<typeof import("@/lib/api-utils")>()),
  requirePermission: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/server/audit-safe", () => ({
  recordAuditEventSafely: vi.fn().mockResolvedValue(true),
  changedFieldNames: () => [],
}));
vi.mock("@/lib/auth", () => ({ getSession: vi.fn().mockResolvedValue({ user: { id: "u1" } }) }));
vi.mock("@/env", () => ({ env: { CRON_SECRET: "test-cron-secret" } }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }));
vi.mock("@/modules/maintenance", () => ({ maintenanceOrchestrator: { run: vi.fn() } }));
vi.mock("@/lib/server-queries", () => ({
  postsQueries: { getPostById: vi.fn() },
  siteSettingsQueries: {},
}));
vi.mock("@/modules/site-settings", () => ({
  siteSettingsUseCases: {
    updateDefault: vi.fn(),
    updateAboutContent: vi.fn(),
    updateNewsletterSettings: vi.fn(),
  },
}));
vi.mock("@/modules/posts", () => ({
  postDraftUseCases: { listPending: async () => [] },
  postsUseCases: {
    createPost: vi.fn(),
    setPostFeatured: vi.fn(),
    updatePostWithVersion: vi.fn(),
    removePost: vi.fn(),
    restorePost: vi.fn(),
    batchPostAction: vi.fn(),
    importPosts: vi.fn(),
    restorePostVersion: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    removeCategory: vi.fn(),
    mergeCategory: vi.fn(),
    restoreCategory: vi.fn(),
    createTag: vi.fn(),
    updateTag: vi.fn(),
    removeTag: vi.fn(),
    mergeTag: vi.fn(),
    restoreTag: vi.fn(),
  },
}));

const context = { params: Promise.resolve({ id: "id-1" }) };
const versionContext = { params: Promise.resolve({ id: "id-1", versionId: "v1" }) };

/** 建立帶 JSON 本體的請求。 */
function json(body: unknown, method = "POST"): NextRequest {
  return new NextRequest("http://localhost/api/test", {
    method,
    body: JSON.stringify(body),
    // 寫入端點要求同源
    headers: { "content-type": "application/json", origin: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost").origin },
  });
}

const postBody = { title: "T", slug: "s", excerpt: "e", content: "c" };
const cronRequest = () =>
  new NextRequest("http://localhost/api/cron/publish-scheduled", {
    headers: { authorization: "Bearer test-cron-secret" },
  });

/** 讓 use case 回傳指定的值。 */
function resolves(fn: unknown, value: unknown = {}): void {
  vi.mocked(fn as (...args: unknown[]) => Promise<unknown>).mockResolvedValue(value);
}

/** 讓 use case 失敗。 */
function rejects(fn: unknown): void {
  vi.mocked(fn as (...args: unknown[]) => Promise<unknown>).mockRejectedValue(new Error("db down"));
}

/** 排程維護的回傳值。 */
function maintenance(publishedCount: number) {
  return {
    counts: {},
    failedJobs: [],
    published: Array.from({ length: publishedCount }, (_, i) => ({
      id: `p${i}`,
      slug: `s${i}`,
      publishedAt: new Date(),
    })),
  };
}

type Mutation = {
  name: string;
  succeed: () => void;
  fail: () => void;
  call: () => Promise<Response>;
};

const mutations: Mutation[] = [
  {
    name: "POST /api/posts（非草稿）",
    succeed: () => resolves(postsUseCases.createPost, { id: "p", changes: [] }),
    fail: () => rejects(postsUseCases.createPost),
    call: () => createPost(json({ ...postBody, status: "PUBLISHED" })),
  },
  {
    name: "PUT /api/posts/[id]（影響公開頁）",
    succeed: () =>
      resolves(postsUseCases.updatePostWithVersion, { ok: true, id: "id-1", updatedAt: new Date(), affectsPublic: true, changes: [] }),
    fail: () => resolves(postsUseCases.updatePostWithVersion, { ok: false, reason: "conflict" }),
    call: () => updatePost(json(postBody, "PUT"), context),
  },
  {
    name: "PATCH /api/posts/[id] featured（非草稿）",
    succeed: () => {
      resolves(postsUseCases.setPostFeatured, { id: "id-1", featured: true, affectsPublic: true, changes: [] });
    },
    fail: () => {
      rejects(postsUseCases.setPostFeatured);
    },
    call: () => patchPost(json({ featured: true }, "PATCH"), context),
  },
  {
    name: "PATCH /api/posts/[id] restore",
    succeed: () => resolves(postsUseCases.restorePost),
    fail: () => rejects(postsUseCases.restorePost),
    call: () => patchPost(json({ restore: true }, "PATCH"), context),
  },
  {
    name: "DELETE /api/posts/[id]",
    succeed: () => resolves(postsUseCases.removePost),
    fail: () => rejects(postsUseCases.removePost),
    call: () => deletePost(json({}, "DELETE"), context),
  },
  {
    name: "POST /api/posts/batch",
    succeed: () => resolves(postsUseCases.batchPostAction, { count: 1, results: [] }),
    fail: () => rejects(postsUseCases.batchPostAction),
    call: () => batchPosts(json({ action: "publish", postIds: ["a"] })),
  },
  {
    name: "POST /api/posts/batch 設為草稿",
    succeed: () => resolves(postsUseCases.batchPostAction, { count: 2, results: [] }),
    fail: () => rejects(postsUseCases.batchPostAction),
    call: () => batchPosts(json({ action: "draft", postIds: ["a", "b"] })),
  },
  {
    name: "POST /api/posts/batch 刪除",
    succeed: () => resolves(postsUseCases.batchPostAction, { count: 2, results: [] }),
    fail: () => rejects(postsUseCases.batchPostAction),
    call: () => batchPosts(json({ action: "delete", postIds: ["a", "b"] })),
  },
  {
    name: "POST /api/posts/import",
    succeed: () => resolves(postsUseCases.importPosts, { created: 0, updated: 1, skipped: 0, publicationChanges: [] }),
    fail: () => rejects(postsUseCases.importPosts),
    call: () => importPosts(json({ posts: [postBody] })),
  },
  // 目前行為：還原一律失效。之後公開文章的還原只寫入未發布的變更，不再失效。
  {
    name: "POST /api/posts/[id]/versions/[versionId]",
    succeed: () => resolves(postsUseCases.restorePostVersion, { ok: true }),
    fail: () => resolves(postsUseCases.restorePostVersion, { ok: false, error: "conflict" }),
    call: () => restoreVersion(json({}), versionContext),
  },
  {
    name: "POST /api/categories",
    succeed: () => resolves(postsUseCases.createCategory),
    fail: () => rejects(postsUseCases.createCategory),
    call: () => createCategory(json({ name: "N", slug: "n" })),
  },
  {
    name: "PUT /api/categories/[id]",
    succeed: () => resolves(postsUseCases.updateCategory),
    fail: () => rejects(postsUseCases.updateCategory),
    call: () => updateCategory(json({ name: "N", slug: "n" }, "PUT"), context),
  },
  {
    name: "DELETE /api/categories/[id]",
    succeed: () => resolves(postsUseCases.removeCategory),
    fail: () => rejects(postsUseCases.removeCategory),
    call: () => deleteCategory(json({}, "DELETE"), context),
  },
  {
    name: "PATCH /api/categories/[id] 合併",
    succeed: () => resolves(postsUseCases.mergeCategory, { movedPosts: 1 }),
    fail: () => rejects(postsUseCases.mergeCategory),
    call: () => patchCategory(json({ mergeIntoId: "t" }, "PATCH"), context),
  },
  {
    name: "PATCH /api/categories/[id] 復原",
    succeed: () => resolves(postsUseCases.restoreCategory),
    fail: () => rejects(postsUseCases.restoreCategory),
    call: () => patchCategory(json({}, "PATCH"), context),
  },
  {
    name: "POST /api/tags",
    succeed: () => resolves(postsUseCases.createTag),
    fail: () => rejects(postsUseCases.createTag),
    call: () => createTag(json({ name: "N", slug: "n" })),
  },
  {
    name: "PUT /api/tags/[id]",
    succeed: () => resolves(postsUseCases.updateTag),
    fail: () => rejects(postsUseCases.updateTag),
    call: () => updateTag(json({ name: "N", slug: "n" }, "PUT"), context),
  },
  {
    name: "DELETE /api/tags/[id]",
    succeed: () => resolves(postsUseCases.removeTag),
    fail: () => rejects(postsUseCases.removeTag),
    call: () => deleteTag(json({}, "DELETE"), context),
  },
  {
    name: "PATCH /api/tags/[id] 合併",
    succeed: () => resolves(postsUseCases.mergeTag, { movedPosts: 1 }),
    fail: () => rejects(postsUseCases.mergeTag),
    call: () => patchTag(json({ mergeIntoId: "t" }, "PATCH"), context),
  },
  {
    name: "PUT /api/site-settings",
    succeed: () => resolves(siteSettingsUseCases.updateDefault),
    fail: () => rejects(siteSettingsUseCases.updateDefault),
    call: () => updateSettings(json({ siteName: "N" }, "PUT")),
  },
  {
    name: "PUT /api/site-settings/about",
    succeed: () => resolves(siteSettingsUseCases.updateAboutContent),
    fail: () => rejects(siteSettingsUseCases.updateAboutContent),
    call: () => updateAbout(json({}, "PUT")),
  },
  {
    name: "PATCH /api/admin/subscribers/settings",
    succeed: () => resolves(siteSettingsUseCases.updateNewsletterSettings),
    fail: () => rejects(siteSettingsUseCases.updateNewsletterSettings),
    call: () => updateNewsletterSettings(json({ showNewsletter: false }, "PATCH")),
  },
  {
    name: "GET /api/cron/publish-scheduled（有發佈）",
    succeed: () => resolves(maintenanceOrchestrator.run, maintenance(1)),
    fail: () => rejects(maintenanceOrchestrator.run),
    call: () => runCron(cronRequest()),
  },
];

const unaffected: Array<Pick<Mutation, "name" | "succeed" | "call">> = [
  {
    name: "建立草稿",
    succeed: () => resolves(postsUseCases.createPost, { id: "p", changes: [] }),
    call: () => createPost(json(postBody)),
  },
  {
    name: "草稿對草稿的 PUT（自動儲存）",
    succeed: () =>
      resolves(postsUseCases.updatePostWithVersion, { ok: true, id: "id-1", updatedAt: new Date(), affectsPublic: false, changes: [] }),
    call: () => updatePost(json(postBody, "PUT"), context),
  },
  {
    name: "草稿切換 featured",
    succeed: () => {
      resolves(postsUseCases.setPostFeatured, { id: "id-1", featured: true, affectsPublic: false });
    },
    call: () => patchPost(json({ featured: true }, "PATCH"), context),
  },
  {
    name: "批次沒有異動任何文章",
    succeed: () => resolves(postsUseCases.batchPostAction, { count: 0, results: [] }),
    call: () => batchPosts(json({ action: "publish", postIds: ["a"] })),
  },
  {
    name: "匯入全部略過",
    succeed: () => resolves(postsUseCases.importPosts, { created: 0, updated: 0, skipped: 2, publicationChanges: [] }),
    call: () => importPosts(json({ posts: [postBody] })),
  },
  {
    name: "排程沒有到期文章",
    succeed: () => resolves(maintenanceOrchestrator.run, maintenance(0)),
    call: () => runCron(cronRequest()),
  },
];

describe("公開頁快取失效", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost");
  });

  it.each(mutations)("$name 成功時失效一次", async ({ succeed, call }) => {
    succeed();

    const response = await call();

    expect(response.status).toBeLessThan(300);
    expect(revalidatePublicContent).toHaveBeenCalledTimes(1);
  });

  it.each(mutations)("$name 失敗時不失效", async ({ fail, call }) => {
    fail();

    // 排程路由不攔截例外，視同失敗回應
    await call().catch(() => undefined);

    expect(revalidatePublicContent).not.toHaveBeenCalled();
  });

  it.each(unaffected)("$name 不失效", async ({ succeed, call }) => {
    succeed();

    const response = await call();

    expect(response.status).toBeLessThan(300);
    expect(revalidatePublicContent).not.toHaveBeenCalled();
  });

  it("驗證錯誤時不失效", async () => {
    const response = await createPost(json({}));

    expect(response.status).toBe(400);
    expect(revalidatePublicContent).not.toHaveBeenCalled();
  });
});
