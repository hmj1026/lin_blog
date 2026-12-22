import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { casePath, contentPath } from "@/lib/utils/url";
import { normalizeAdminPostListQuery } from "@/modules/posts/application/admin-post-list-query";
import { SearchResultCard } from "@/components/discovery/search-result-card";
import CasesPage from "@/app/(frontend)/cases/page";

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("找不到"); } }));
vi.mock("@/lib/server-queries", () => ({
  postsQueries: {
    listPublishedPostsPaginated: async () => ({ data: [], pagination: { total: 0 } }),
  },
  siteSettingsQueries: { getDefault: async () => null },
}));

it("依類型建立編碼後的網址", () => {
  expect(casePath("甲")).toBe("/cases/%E7%94%B2");
  expect(contentPath("甲", "CASE")).toBe(casePath("甲"));
  expect(contentPath("甲", "ARTICLE")).toBe("/blog/%E7%94%B2");
});

it("後台只接受合法且單一的類型", () => {
  expect(normalizeAdminPostListQuery({ type: "CASE" }).type).toBe("CASE");
  expect(normalizeAdminPostListQuery({ type: "其他" }).type).toBeUndefined();
  expect(normalizeAdminPostListQuery({ type: ["ARTICLE", "CASE"] }).type).toBeUndefined();
});

it("無公開案例時回傳找不到", async () => {
  await expect(CasesPage({})).rejects.toThrow("找不到");
});

it("搜尋卡片標示案例並連到案例頁", () => {
  render(<SearchResultCard post={{ type: "CASE", slug: "demo", title: "範例", excerpt: "摘要", category: null, coverImage: null, publishedAt: null }} />);
  expect(screen.getByText("實戰案例").closest("a")).toHaveAttribute("href", "/cases/demo");
});
