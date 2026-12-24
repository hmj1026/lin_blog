import { describe, expect, it, vi } from "vitest";
import { findHomepageReferences } from "@/lib/server/category-usage";
import { DEFAULT_HOMEPAGE, type HomeSection } from "@/modules/site-appearance/domain/homepage";

const mocks = vi.hoisted(() => ({ getHomepage: vi.fn(), listAllCategories: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({
  siteAppearanceQueries: { getHomepage: mocks.getHomepage },
  postsQueries: { listAllCategories: mocks.listAllCategories },
}));

it("列出指定該分類或連到分類網址的首頁區塊，含停用的區塊", async () => {
  const patches: Partial<Record<HomeSection["key"], Partial<HomeSection>>> = {
    topics: { categoryIds: ["c1"], enabled: false },
    latest: { categoryIds: ["other"] },
    life: { links: [{ label: "日常", href: "/life/daily" }] },
    hero: { links: [{ label: "分類", href: `/category/${encodeURIComponent("舊分類")}` }] },
  };
  mocks.getHomepage.mockResolvedValue({
    ...DEFAULT_HOMEPAGE, sections: DEFAULT_HOMEPAGE.sections.map((section) => ({ ...section, ...patches[section.key] })),
  });
  mocks.listAllCategories.mockResolvedValue([{ id: "c1", slug: "daily" }, { id: "c2", slug: "舊分類" }]);

  expect(await findHomepageReferences("c1")).toEqual(["知識主題", "生活靈感"]);
  expect(await findHomepageReferences("c2")).toEqual(["主視覺"]);
  expect(await findHomepageReferences("missing")).toEqual([]);
});
