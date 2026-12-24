import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();

describe("站點外觀（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("部署後沒有設定，維持經典版型", async () => {
    expect(await siteAppearanceUseCases.getLayout()).toBe("CLASSIC");
  });

  it("可切換與切回，且不改動站點設定", async () => {
    await prisma.siteSetting.create({ data: { key: "default", siteName: "測試站" } });
    const before = await prisma.siteSetting.findMany();

    await siteAppearanceUseCases.changeLayout({ layout: "EDITORIAL" });
    expect(await siteAppearanceUseCases.getLayout()).toBe("EDITORIAL");
    await siteAppearanceUseCases.changeLayout({ layout: "CLASSIC" });
    expect(await siteAppearanceUseCases.getLayout()).toBe("CLASSIC");

    expect(await prisma.siteSetting.findMany()).toEqual(before);
  });

  it("切換時同步舊欄位，退版後版型不變", async () => {
    await siteAppearanceUseCases.changeLayout({ layout: "EDITORIAL" });
    expect(await prisma.siteAppearance.findFirst()).toMatchObject({ layoutKey: "EDITORIAL", layout: "EDITORIAL" });
  });

  it("不認得的代號使用經典版，不影響首頁設定", async () => {
    const homepage = { ...DEFAULT_HOMEPAGE, sections: [...DEFAULT_HOMEPAGE.sections].reverse() };
    await siteAppearanceUseCases.updateHomepage(homepage);
    await prisma.siteAppearance.updateMany({ data: { layoutKey: "NEWER" } });
    expect(await siteAppearanceUseCases.getLayout()).toBe("CLASSIC");
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(homepage);
  });

  it("新增代號欄位時由舊欄位回填；沒有設定時不新增資料", async () => {
    const sql = readFileSync("prisma/migrations/20261224150000_add_site_layout_key/migration.sql", "utf8");
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE TEMP TABLE "SiteAppearance" ("key" TEXT, "layout" "SiteLayout") ON COMMIT DROP`);
      await tx.$executeRawUnsafe(`INSERT INTO "SiteAppearance" VALUES ('a', 'EDITORIAL'), ('b', 'CLASSIC')`);
      for (const statement of sql.split(";").filter((part) => part.trim())) await tx.$executeRawUnsafe(statement);
      expect(await tx.$queryRaw`SELECT "key", "layoutKey" FROM "SiteAppearance" ORDER BY "key"`).toEqual([
        { key: "a", layoutKey: "EDITORIAL" }, { key: "b", layoutKey: "CLASSIC" },
      ]);
      await tx.$executeRawUnsafe(`INSERT INTO "SiteAppearance" ("key", "layout") VALUES ('c', 'CLASSIC')`);
      expect(await tx.$queryRaw`SELECT "layoutKey" FROM "SiteAppearance" WHERE "key" = 'c'`).toEqual([{ layoutKey: "CLASSIC" }]);
    });
    expect(await prisma.siteAppearance.count()).toBe(0);
  });
});
