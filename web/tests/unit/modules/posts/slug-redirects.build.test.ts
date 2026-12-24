import { describe, expect, it } from "vitest";
import { buildSlugRedirects, resolveSlugRedirect, toRedirectLookup, type SlugRedirectSources } from "@/modules/posts/domain/slug-redirects";

const sources: SlugRedirectSources = {
  history: [
    { resourceType: "POST", slug: "old-post", resourceId: "p1" },
    { resourceType: "POST", slug: "old-case", resourceId: "p2" },
    { resourceType: "POST", slug: "reused", resourceId: "p1" },
    { resourceType: "POST", slug: "unpublished", resourceId: "missing" },
    { resourceType: "TAG", slug: "old-tag", resourceId: "t1" },
    { resourceType: "TAG", slug: "標籤名", resourceId: "t1" },
    { resourceType: "CATEGORY", slug: "old-cat", resourceId: "c1" },
    { resourceType: "CATEGORY", slug: "old-life", resourceId: "c2" },
    { resourceType: "CATEGORY", slug: "old-hidden", resourceId: "c3" },
    { resourceType: "CATEGORY", slug: "日常", resourceId: "c1" },
  ],
  posts: [{ id: "p1", slug: "new-post", type: "ARTICLE" }, { id: "p2", slug: "new-case", type: "CASE" }],
  categories: [
    { id: "c1", slug: "tech", name: "技術", purpose: "PROFESSIONAL" },
    { id: "c2", slug: "daily", name: "日常", purpose: "LIFE" },
    { id: "c3", slug: "secret", name: "內部", purpose: "HIDDEN" },
  ],
  tags: [{ id: "t1", slug: "new-tag", name: "標籤名" }],
  livePostSlugs: ["reused"],
};
const table = buildSlugRedirects(sources);
const follow = (pathname: string, query = "") => {
  const params = new URLSearchParams(query);
  const lookup = toRedirectLookup(pathname, params);
  return lookup && resolveSlugRedirect(table, lookup, params);
};

describe("舊代稱轉址對照表", () => {
  it("文章與案例轉到目前網址；代稱重新使用中或目的不可公開時不轉", () => {
    expect(follow("/blog/old-post")).toBe("/blog/new-post");
    expect(follow("/cases/old-case")).toBe("/cases/new-case");
    expect(follow("/blog/reused")).toBeNull();
    expect(follow("/blog/unpublished")).toBeNull();
  });

  it("標籤轉到目前代稱；仍作為名稱使用的不轉", () => {
    expect(follow("/tag/old-tag")).toBe("/tag/new-tag");
    expect(follow(`/tag/${encodeURIComponent("標籤名")}`)).toBeNull();
  });

  it("分類依用途轉到公開網址，隱藏分類不轉", () => {
    expect(follow("/category/old-cat")).toBe("/category/tech");
    expect(follow("/category/old-life")).toBe("/life/daily");
    expect(follow("/life/old-life")).toBe("/life/daily");
    expect(follow("/category/old-hidden")).toBeNull();
    expect(follow("/blog", "category=old-hidden")).toBeNull();
  });

  it("文章總覽的分類參數換成目的網址，其他參數保留", () => {
    expect(follow("/blog", "category=old-cat&page=2")).toBe("/blog?category=tech&page=2");
    expect(follow("/blog", "category=old-life&page=2")).toBe("/life/daily?page=2");
  });

  it("生活分類的代稱與名稱只有 /life 一個網址，即使名稱曾是其他分類的代稱", () => {
    expect(follow("/category/daily")).toBe("/life/daily");
    expect(follow("/blog", "category=daily")).toBe("/life/daily");
    expect(follow("/blog", `category=${encodeURIComponent("日常")}`)).toBe("/life/daily");
  });

  it("不需轉址的路徑不查對照表", () => {
    expect(follow("/blog")).toBeNull();
    expect(follow("/about/team")).toBeNull();
    expect(follow("/blog/a/b")).toBeNull();
  });
});
