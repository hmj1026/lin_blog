import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import Contact, { generateMetadata as contactMeta } from "@/app/(frontend)/contact/page";
import Collaboration, { generateMetadata as collaborationMeta } from "@/app/(frontend)/collaboration/page";
import sitemap from "@/app/sitemap";

const { settings, page, posts, error } = vi.hoisted(() => ({
  settings: vi.fn(), page: vi.fn(), posts: vi.fn(), error: vi.fn(),
}));
vi.mock("@/lib/server-queries", () => ({
  siteSettingsQueries: { getDefault: settings },
  sitePagesQueries: { getCollaboration: page },
  postsQueries: { listPublishedForSitemap: posts },
}));
vi.mock("@/lib/logger", () => ({ logger: { error } }));
vi.mock("next/navigation", () => ({ notFound: () => { throw Error("404"); } }));

for (const [name, component, metadata, query] of [
  ["聯絡我", Contact, contactMeta, settings],
  ["合作邀約", Collaboration, collaborationMeta, page],
] as const) {
  it(name + "未發布時回 404 且不洩漏草稿", async () => {
    query.mockResolvedValue({ showContact: false, published: false, contactTitle: "草稿", title: "草稿", seoTitle: "草稿" });
    await expect(component()).rejects.toThrow("404");
    expect(await metadata()).toEqual({});
  });
  it(name + "讀取失敗時拋錯，不誤報為 404", async () => {
    query.mockRejectedValue(Error("查詢失敗"));
    await expect(component()).rejects.toThrow("查詢失敗");
    await expect(metadata()).rejects.toThrow("查詢失敗");
  });
  it(name + "空白欄位使用預設標題且不顯示空區塊", async () => {
    query.mockResolvedValue({ showContact: true, published: true, title: " ", contactTitle: " ", contactEmail: " ", contactDesc: " " });
    const { container } = render(await component());
    expect(screen.getByRole("heading")).toHaveTextContent(name);
    expect(await metadata()).toMatchObject({ title: name });
    expect(container.querySelector("form, a, p, [data-testid=social-links]")).toBeNull();
  });
}

it("聯絡頁提供信箱和已啟用的社群連結", async () => {
  settings.mockResolvedValue({ showContact: true, contactTitle: "來信", contactDesc: "說明", contactEmail: "a@example.org", showLine: true, lineUrl: "https://line.me/" });
  render(await Contact());
  expect(screen.getByText("說明")).toBeVisible();
  expect(screen.getByText("a@example.org")).toHaveAttribute("href", "mailto:a@example.org");
  expect(screen.getByTitle("LINE")).toHaveAttribute("href", "https://line.me/");
  expect(await contactMeta()).toMatchObject({ title: "來信", description: "說明" });
});

it("合作頁顯示內文並優先採用搜尋標題", async () => {
  const data = { published: true, title: "合作", content: "<p>提案</p>", seoDescription: "方式" };
  page.mockResolvedValue(data);
  render(await Collaboration());
  expect(screen.getByText("提案")).toBeVisible();
  expect(await collaborationMeta()).toMatchObject({ title: "合作" });
  page.mockResolvedValue({ ...data, seoTitle: "邀約" });
  expect(await collaborationMeta()).toMatchObject({ title: "邀約", description: "方式" });
});

it.each([0,1,2,3,4,5,6,7])("網站地圖依各頁發布狀態收錄，組合 %i", async (mask) => {
  settings.mockResolvedValue({ showAbout: Boolean(mask & 1), showContact: Boolean(mask & 2) });
  page.mockResolvedValue({ published: Boolean(mask & 4) });
  posts.mockResolvedValue([]);
  const paths = (await sitemap()).map(entry => new URL(entry.url).pathname);
  ["/about", "/contact", "/collaboration"].forEach((path, i) => {
    expect(paths.includes(path)).toBe(Boolean(mask & (1 << i)));
  });
});

it("網站地圖各來源失敗不影響其他項目", async () => {
  settings.mockRejectedValue(Error());
  page.mockResolvedValue({ published: true });
  posts.mockResolvedValue([{ slug: "ok", updatedAt: new Date() }]);
  const paths = async () => (await sitemap()).map(entry => new URL(entry.url).pathname);
  expect(await paths()).toEqual(expect.arrayContaining(["/blog/ok", "/collaboration"]));
  expect(error).toHaveBeenCalledWith("sitemap.generate.error", { code: "SETTINGS_QUERY_FAILED" });
  settings.mockResolvedValue({ showContact: true });
  posts.mockRejectedValue(Error());
  expect(await paths()).toEqual(expect.arrayContaining(["/contact", "/collaboration"]));
  page.mockRejectedValue(Error());
  expect(await paths()).toContain("/contact");
  expect(error).toHaveBeenCalledWith("sitemap.generate.error", { code: "COLLABORATION_QUERY_FAILED" });
});

it("合作邀約以沙箱隔離原始 HTML", async () => {
  page.mockResolvedValue({
    published: true, allowRawHtml: true, showRawHtmlToc: true,
    content: "<h2>邀約流程</h2><p>請來信</p>",
  });
  const { container } = render(await Collaboration());
  const frame = container.querySelector("iframe");
  expect(frame).toHaveAttribute("sandbox", "allow-scripts");
  expect(frame?.getAttribute("srcdoc")).toContain("請來信");
  expect(screen.queryByText("請來信")).toBeNull();
});
