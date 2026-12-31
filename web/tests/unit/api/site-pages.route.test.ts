import { expect, it, vi } from "vitest";
import * as route from "@/app/api/site-pages/collaboration/route";

const { permission, get } = vi.hoisted(() => ({ permission: vi.fn(), get: vi.fn() }));
vi.mock("@/lib/api-utils", async (original) => ({
  ...await original<typeof import("@/lib/api-utils")>(), requirePermission: permission,
}));
vi.mock("@/lib/server-queries", () => ({ sitePagesQueries: { getCollaboration: get } }));

const read = () => route.GET(new Request("https://example.org/api/site-pages/collaboration"));

it("拒絕無權限的讀取且不存取內容", async () => {
  permission.mockResolvedValue(new Response(null, { status: 403 }));
  expect((await read()).status).toBe(403);
  expect(permission).toHaveBeenCalledWith("settings:manage");
  expect(get).not.toHaveBeenCalled();
});

it("管理員可讀取公開內容；不提供略過草稿的直接寫入", async () => {
  const page = { title: "公開標題", published: true };
  permission.mockResolvedValue(null);
  get.mockResolvedValue(page);
  expect(await (await read()).json()).toEqual({ success: true, data: page });
  expect(route).not.toHaveProperty("PUT");
});
