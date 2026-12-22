import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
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
});
