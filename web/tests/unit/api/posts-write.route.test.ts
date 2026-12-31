import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as createCategory } from "@/app/api/categories/route";
import { PUT as updateCategory, DELETE as removeCategory } from "@/app/api/categories/[id]/route";
import { POST as createTag } from "@/app/api/tags/route";
import { PUT as updateTag, DELETE as removeTag } from "@/app/api/tags/[id]/route";
import { PATCH as patchPost } from "@/app/api/posts/[id]/route";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { Request } from "./helpers/same-origin-request";

// 使用真正的文章模組，驗證從資料庫到 HTTP 回應之間的錯誤轉換與快取行為。
const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  category: { findUnique: vi.fn(), update: vi.fn() },
  tag: { findUnique: vi.fn(), update: vi.fn() },
  post: { count: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  $queryRaw: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("@/lib/api-utils", async (original) => ({
  ...await original<typeof import("@/lib/api-utils")>(), requirePermission: async () => null,
}));
vi.mock("@/lib/server/revision-context", () => ({ revisionContext: async () => ({ actorId: "u1" }) }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({ postsQueries: {}, siteSettingsQueries: {} }));

const context = { params: Promise.resolve({ id: "1" }) };
const failure = (code: string) => new Prisma.PrismaClientKnownRequestError("資料庫原文", { code, clientVersion: "test" });
const request = (method: string, body: object = {}) => new Request("http://localhost/api", { method, body: JSON.stringify(body) });

beforeEach(() => vi.clearAllMocks());

describe.each([
  ["分類", db.category, createCategory, updateCategory, removeCategory],
  ["標籤", db.tag, createTag, updateTag, removeTag],
] as const)("%s 寫入失敗", (label, model, create, update, remove) => {
  const input = { slug: "used", name: "名稱" };

  it.each([true, false])("新增或更新代稱重複回傳 409，項目在垃圾桶內為 %s", async (deleted) => {
    db.$transaction.mockRejectedValue(failure("P2002"));
    model.findUnique.mockResolvedValue({ name: "舊項目", deletedAt: deleted ? new Date() : null });
    const message = deleted
      ? `代稱已被使用：垃圾桶中的${label}「舊項目」占用此代稱，請到垃圾桶復原並改掉它的代稱，或改用其他代稱`
      : "代稱已被使用";

    for (const response of [await create(request("POST", input)), await update(request("PUT", input), context)]) {
      expect(response.status).toBe(409);
      expect((await response.json()).message).toBe(message);
    }
    expect(revalidatePublicContent).not.toHaveBeenCalled();
  });

  it("更新或刪除不存在的項目回傳 404", async () => {
    db.$transaction.mockRejectedValue(failure("P2025"));
    model.update.mockRejectedValue(failure("P2025"));
    for (const response of [await update(request("PUT", input), context), await remove(request("DELETE"), context)]) {
      expect(response.status).toBe(404);
      expect((await response.json()).message).toBe(`${label}不存在`);
    }
    expect(revalidatePublicContent).not.toHaveBeenCalled();
  });
});

it.each([
  ["DRAFT", 0], ["PUBLISHED", 1], ["SCHEDULED", 1],
] as const)("切換 %s 文章的精選時刷新公開快取 %i 次", async (status, times) => {
  db.$transaction.mockImplementation(async (work: (tx: typeof db) => unknown) => work(db));
  db.post.findFirst.mockResolvedValue({ status, publishedAt: null, deletedAt: null, updatedAt: new Date() });
  const response = await patchPost(request("PATCH", { featured: true }), context);
  expect(response.status).toBe(200);
  expect(revalidatePublicContent).toHaveBeenCalledTimes(times);
});
