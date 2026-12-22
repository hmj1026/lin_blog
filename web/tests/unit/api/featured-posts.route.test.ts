import { expect, it, vi } from "vitest";
import { GET } from "@/app/api/site-appearance/featured-posts/route";
import { jsonError, requirePermission } from "@/lib/api-utils";

const listAdminPosts = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server-queries", () => ({ postsQueries: { listAdminPosts } }));
vi.mock("@/lib/api-utils", async original => ({ ...await original<typeof import("@/lib/api-utils")>(), requirePermission: vi.fn() }));

/** 模擬後台送出的搜尋參數。 */
function request(params: string) {
  return GET(new Request("http://localhost/api/site-appearance/featured-posts?" + params));
}

it("沒有設定權限時拒絕搜尋", async () => {
  vi.mocked(requirePermission).mockResolvedValueOnce(jsonError("禁止存取", 403));
  expect((await request("query=甲")).status).toBe(403);
  expect(requirePermission).toHaveBeenCalledWith("settings:manage");
  expect(listAdminPosts).not.toHaveBeenCalled();
});

it("空白關鍵字不查詢文章", async () => {
  expect(await (await request("query=+")).json()).toMatchObject({ data: { items: [], totalPages: 0 } });
  expect(listAdminPosts).not.toHaveBeenCalled();
});

it.each([["2x", 1], ["2", 2]])("頁碼 %s 只回傳公開文章的識別碼與標題", async (raw, page) => {
  const post = { id: "1", title: "甲", status: "PUBLISHED", publishedAt: null, deletedAt: null };
  listAdminPosts.mockResolvedValueOnce({ data: [post, { ...post, publishedAt: new Date("2100-01-01") }], pagination: { totalPages: 3 } });
  const response = await request("query=+甲+&page=" + raw);
  expect(listAdminPosts).toHaveBeenLastCalledWith({ query: "甲", page, pageSize: 10, sort: "published-desc", deleted: false, type: "ARTICLE", status: "PUBLISHED" });
  expect((await response.json()).data).toEqual({ items: [{ id: "1", title: "甲" }], totalPages: 3 });
});
