import { expect, type Page } from "@playwright/test";
import { createPrismaClient } from "../../../src/lib/prisma-client";
import { DEFAULT_HOMEPAGE, type PageSwitches } from "../../../src/modules/site-appearance/domain/homepage";
import { SAME_ORIGIN } from "./auth";
import { loadDatabaseUrl } from "./db";

/** 直接公開頁面開關，首頁區塊與導覽維持目前內容；草稿流程另有測試。 */
export async function setPageSwitches(page: Page, switches: Partial<PageSwitches>): Promise<void> {
  const prisma = createPrismaClient(loadDatabaseUrl());
  const row = await prisma.siteAppearance.findUnique({ where: { key: "default" } }).finally(() => prisma.$disconnect());
  const response = await page.request.put("/api/site-appearance/homepage", {
    headers: SAME_ORIGIN,
    data: { sections: row?.homeSections ?? DEFAULT_HOMEPAGE.sections, navItems: row?.navItems ?? DEFAULT_HOMEPAGE.navItems, ...switches },
  });
  expect(response.ok(), `切換頁面開關失敗：${response.status()}`).toBeTruthy();
}
