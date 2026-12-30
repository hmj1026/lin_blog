import { expect, it, vi } from "vitest";
import { GET } from "@/app/api/site-appearance/featured-posts/route";
import { jsonError, requireAnyPermission } from "@/lib/api-utils";

const listAdminPosts = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server-queries", () => ({ postsQueries: { listAdminPosts } }));
vi.mock("@/lib/api-utils", async original => ({ ...await original<typeof import("@/lib/api-utils")>(), requireAnyPermission: vi.fn() }));

/** 模擬後台送出的搜尋參數。 */
function request(params: string) {
  return GET(new Request("http://localhost/api/site-appearance/featured-posts?" + params));
}

it("沒有草稿或設定權限時拒絕搜尋", async () => {
  vi.mocked(requireAnyPermission).mockResolvedValueOnce(jsonError("禁止存取", 403));
  expect((await request("query=甲")).status).toBe(403);
  expect(requireAnyPermission).toHaveBeenCalledWith(["settings:manage", "pages:draft"]);
  expect(listAdminPosts).not.toHaveBeenCalled();
});

it("空白關鍵字列出最新的公開文章", async () => {
  listAdminPosts.mockResolvedValueOnce({ data: [], pagination: { totalPages: 1 } });
  expect((await request("query=+")).status).toBe(200);
  expect(listAdminPosts).toHaveBeenLastCalledWith(expect.objectContaining({ query: undefined, page: 1, sort: "published-desc", status: "PUBLISHED" }));
});

it.each([["2x", 1], ["2", 2]])("頁碼 %s 只回傳公開文章的識別碼與標題", async (raw, page) => {
  const post = { id: "1", title: "甲", status: "PUBLISHED", publishedAt: null, deletedAt: null };
  listAdminPosts.mockResolvedValueOnce({ data: [post, { ...post, publishedAt: new Date("2100-01-01") }], pagination: { totalPages: 3 } });
  const response = await request("query=+甲+&page=" + raw);
  expect(listAdminPosts).toHaveBeenLastCalledWith({ query: "甲", page, pageSize: 10, sort: "published-desc", deleted: false, type: "ARTICLE", status: "PUBLISHED" });
  expect((await response.json()).data).toEqual({ items: [{ id: "1", title: "甲" }], totalPages: 3 });
});
