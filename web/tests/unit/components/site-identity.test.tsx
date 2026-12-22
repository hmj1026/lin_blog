import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AuthorChip } from "@/components/author-chip";
import { Logo } from "@/components/logo";
import { toFrontendPost, type PostWithRelations } from "@/lib/frontend/post";
import { GET } from "@/app/feed.xml/route";

const post = { categories: [], tags: [], author: { name: "私人帳號" }, title: "文章", excerpt: "摘要", createdAt: new Date(0) } as unknown as PostWithRelations;
vi.mock("@/lib/server-queries", () => ({
  postsQueries: { listPublishedPosts: async () => [post] },
  siteSettingsQueries: { getDefault: vi.fn(async () => ({ authorName: "林小雨", siteName: "站名" })) },
}));

it("既有文章與 RSS 均忽略登入帳號", async () => {
  const view = toFrontendPost(post, { authorName: "林小雨", siteName: "站名" });
  expect(view.author.name).toBe("林小雨");
  const xml = await (await GET()).text();
  expect(xml).toContain("<author>林小雨</author>");
  expect(xml).not.toMatch(/私人帳號|Lin Blog/);
});

it("作者留空時使用站名縮寫，沒有頭銜就不顯示第二行", () => {
  render(<AuthorChip author={toFrontendPost(post, { siteName: "星光筆記" }).author} />);
  expect(screen.getByText("星光")).toBeVisible();
  expect(screen.queryByText("作者")).toBeNull();
});

it("兩個名稱都空白就隱藏作者", () => {
  const { container } = render(<AuthorChip author={toFrontendPost(post, { authorName: " " }).author} />);
  expect(container).toBeEmptyDOMElement();
});

it("圖片失敗時保留中文縮寫及站點名稱", () => {
  render(<><AuthorChip author={{ name: "林小雨", avatar: "/a.jpg" }} /><Logo siteName="星光筆記" brandLogo="/b.jpg" /></>);
  fireEvent.error(screen.getByAltText("林小雨的頭像"));
  fireEvent.error(screen.getByAltText("星光筆記的品牌標誌"));
  expect(screen.getByText("林小")).toBeVisible();
  expect(screen.getByText("星光筆記")).toBeVisible();
  expect(screen.queryByText(/^(LB|Lin|Lin Blog)$/)).toBeNull();
});

it("RSS 在站點設定讀取失敗時使用網域，不填入虛構作者", async () => {
  const { siteSettingsQueries } = await import("@/lib/server-queries");
  const { getSiteUrl } = await import("@/lib/utils/url");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    vi.mocked(siteSettingsQueries.getDefault).mockRejectedValueOnce(new Error("資料庫離線"));
    const response = await GET();
    const xml = await response.text();
    expect(response.status).toBe(200);
    expect(xml).toContain(`<title>${new URL(getSiteUrl()).hostname}</title>`);
    expect(xml).not.toMatch(/<author>|Lin Blog|私人帳號/);
    expect(log).toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});

it("新增文章不必綁定帳號也顯示站點作者", () => {
  const view = toFrontendPost({ ...post, author: null }, { authorName: "星星", authorTitle: "主編" });
  expect(view.author).toMatchObject({ name: "星星", title: "主編" });
});
