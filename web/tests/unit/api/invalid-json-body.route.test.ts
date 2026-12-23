import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { logger } from "@/lib/logger";

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/db", () => ({ prisma: {} }));
// 具備所有權限的管理者，讓請求走到讀取內容的步驟
vi.mock("@/lib/auth", () => ({
  getSession: async () => ({ user: { id: "admin", roleId: "admin", permissions: { includes: () => true } } }),
}));

type Handler = (request: NextRequest, context: { params: Promise<{ id: string }> }) => Promise<Response>;

const ROUTES: Array<[string, string, () => Promise<unknown>]> = [
  ["POST", "/api/categories", () => import("@/app/api/categories/route")],
  ["PUT", "/api/categories/[id]", () => import("@/app/api/categories/[id]/route")],
  ["POST", "/api/tags", () => import("@/app/api/tags/route")],
  ["PUT", "/api/tags/[id]", () => import("@/app/api/tags/[id]/route")],
  ["POST", "/api/posts", () => import("@/app/api/posts/route")],
  ["PUT", "/api/posts/[id]", () => import("@/app/api/posts/[id]/route")],
  ["PATCH", "/api/posts/[id]", () => import("@/app/api/posts/[id]/route")],
  ["POST", "/api/posts/batch", () => import("@/app/api/posts/batch/route")],
  ["POST", "/api/posts/import", () => import("@/app/api/posts/import/route")],
  ["POST", "/api/roles", () => import("@/app/api/roles/route")],
  ["PUT", "/api/roles/[id]", () => import("@/app/api/roles/[id]/route")],
  ["POST", "/api/users", () => import("@/app/api/users/route")],
  ["PUT", "/api/users/[id]", () => import("@/app/api/users/[id]/route")],
  ["PUT", "/api/site-settings", () => import("@/app/api/site-settings/route")],
  ["PUT", "/api/site-settings/about", () => import("@/app/api/site-settings/about/route")],
  ["PUT", "/api/site-pages/collaboration", () => import("@/app/api/site-pages/collaboration/route")],
  ["PUT", "/api/site-appearance", () => import("@/app/api/site-appearance/route")],
  ["PUT", "/api/site-appearance/homepage", () => import("@/app/api/site-appearance/homepage/route")],
];

describe("後台 API 收到無法使用的 JSON", () => {
  beforeEach(() => vi.clearAllMocks());

  describe.each(ROUTES)("%s %s", (method, path, load) => {
    it.each([
      ["格式錯誤", "{"],
      ["空白", ""],
      ["不是物件", "null"],
    ])("內容%s時回 400，不記錄為系統錯誤", async (_name, body) => {
      const handler = (await load() as Record<string, Handler>)[method];
      const origin = new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost").origin;
      const request = new NextRequest(`${origin}${path}`, { method, body, headers: { origin } });

      const response = await handler(request, { params: Promise.resolve({ id: "1" }) });

      expect(response.status).toBe(400);
      expect(logger.error).not.toHaveBeenCalled();
    });
  });
});
