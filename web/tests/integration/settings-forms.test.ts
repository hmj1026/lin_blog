import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getPublishedPages } from "@/lib/server/storefront";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { createTestPrismaClient, truncateAll, waitUntilBlocked } from "./helpers/db";

const db = createTestPrismaClient();
afterAll(() => db.$disconnect());

const read = () => db.siteSetting.findUniqueOrThrow({ where: { key: "default" } });

describe("分散在各表單的站點設定（資料庫）", () => {
  beforeEach(async () => {
    await truncateAll(db);
    await db.siteSetting.create({ data: { key: "default", siteName: "舊站名", heroTitle: "舊主標", showAbout: true } });
  });

  it("兩張表單與首頁發布同時寫入各自的欄位，彼此不覆蓋", async () => {
    let saves: Promise<unknown> = Promise.resolve();
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "key" FROM "SiteSetting" FOR UPDATE`;
      saves = Promise.all([
        siteSettingsUseCases.updateDefault({ siteName: "新站名" }),
        siteSettingsUseCases.updateDefault({ heroTitle: "新主標" }),
        siteAppearanceUseCases.updateHomepage({ ...DEFAULT_HOMEPAGE, showBlogLink: false }),
      ]);
      // 第一筆等在列鎖，其餘等在它持有的鎖；確認三筆已重疊才放行
      await waitUntilBlocked(tx, 3);
    });
    await saves;

    expect(await read()).toMatchObject({ siteName: "新站名", heroTitle: "新主標", showBlogLink: false, showAbout: true });
  });

  it("關閉關於我立即反映在公開頁面狀態，其他欄位不變", async () => {
    expect((await getPublishedPages()).about).toBe(true);

    await siteAppearanceUseCases.updateHomepage({ ...DEFAULT_HOMEPAGE, showAbout: false });

    expect((await getPublishedPages()).about).toBe(false);
    expect(await read()).toMatchObject({ siteName: "舊站名", heroTitle: "舊主標", showBlogLink: true });
  });
});
