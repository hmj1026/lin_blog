import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPublishedPages, isUnpublishedPage } from "@/lib/server/published-pages";
import { postsQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";

vi.mock("@/lib/server-queries", () => ({
  postsQueries: { listPublishedPostsPaginated: vi.fn() },
  sitePagesQueries: { getCollaboration: vi.fn() },
  siteSettingsQueries: { getDefault: vi.fn() },
}));

/** 設定三個來源的發布狀態。 */
function given(settings: object | null, cases: number, collaboration: boolean) {
  vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue(settings as never);
  vi.mocked(postsQueries.listPublishedPostsPaginated).mockResolvedValue({ data: [], pagination: { total: cases } } as never);
  vi.mocked(sitePagesQueries.getCollaboration).mockResolvedValue({ published: collaboration } as never);
}

describe("已發布的獨立頁面", () => {
  beforeEach(() => vi.clearAllMocks());

  it("尚未建立設定時只有文章總覽", async () => {
    given(null, 0, false);
    expect(await getPublishedPages()).toEqual({ blog: true, about: false, cases: false, collaboration: false, contact: false });
  });

  it("依各頁的發布狀態回報", async () => {
    given({ showBlogLink: false, showAbout: true, showContact: true }, 1, true);
    expect(await getPublishedPages()).toEqual({ blog: false, about: true, cases: true, collaboration: true, contact: true });
  });

  it("只有內建頁面未發布時才算失效連結，文章總覽永遠可以開啟", async () => {
    given({ showBlogLink: false }, 0, false);
    const pages = await getPublishedPages();
    expect(["/about", "/cases", "/collaboration", "/contact"].every((href) => isUnpublishedPage(href, pages))).toBe(true);
    expect(["/blog", "/category/life", "https://example.com/about", "/cases/demo"].some((href) => isUnpublishedPage(href, pages))).toBe(false);
  });
});
