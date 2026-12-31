import { describe, expect, it, vi } from "vitest";

const findUnique = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ prisma: { siteAppearance: { findUnique } } }));
// React 只在伺服器算繪時記住結果；這裡以同樣的行為代替一次請求
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  cache: <T>(fn: () => T) => { let saved: { value: T } | undefined; return () => (saved ??= { value: fn() }).value; },
}));

describe("站點外觀的讀取", () => {
  it("同一次請求的版型、首頁與版面圖片只讀一次資料庫", async () => {
    findUnique.mockResolvedValue({
      layoutKey: "CLASSIC", layoutSelection: null, homeSections: ["區塊"], navItems: ["導覽"], arrangements: null, sectionExtras: null, placements: { life: {} },
    });
    const { siteAppearanceRepositoryPrisma: repo } = await import("@/modules/site-appearance/infrastructure/prisma/site-appearance.repository.prisma");
    const [layout, homepage, content] = await Promise.all([repo.getLayout(), repo.getHomepage(), repo.getLayoutContent()]);
    expect(layout).toEqual({ layoutKey: "CLASSIC", selection: null });
    expect(homepage).toEqual({ sections: ["區塊"], navItems: ["導覽"] });
    expect(content).toMatchObject({ placements: { life: {} } });
    expect(findUnique).toHaveBeenCalledOnce();
  });
});
