import { expect, type Page } from "@playwright/test";
import { createPrismaClient } from "../../../src/lib/prisma-client";
import { DEFAULT_HOMEPAGE, fillAddedFields, type Homepage, type PageSwitches } from "../../../src/modules/site-appearance/domain/homepage";
import { SAME_ORIGIN } from "./auth";
import { loadDatabaseUrl } from "./db";

/** 目前公開的首頁區塊與導覽，補齊後來加入的項目，才能原樣送回儲存端點。 */
export function readableHomepage(row: { homeSections: unknown; navItems: unknown } | null): Homepage {
  return fillAddedFields({
    sections: (row?.homeSections ?? DEFAULT_HOMEPAGE.sections) as Homepage["sections"],
    navItems: (row?.navItems ?? DEFAULT_HOMEPAGE.navItems) as Homepage["navItems"],
  });
}

/** 直接公開頁面開關，首頁區塊與導覽維持目前內容；草稿流程另有測試。 */
export async function setPageSwitches(page: Page, switches: Partial<PageSwitches>): Promise<void> {
  const prisma = createPrismaClient(loadDatabaseUrl());
  const row = await prisma.siteAppearance.findUnique({ where: { key: "default" } }).finally(() => prisma.$disconnect());
  const response = await page.request.put("/api/site-appearance/homepage", {
    headers: SAME_ORIGIN,
    data: { ...readableHomepage(row), ...switches },
  });
  expect(response.ok(), `切換頁面開關失敗：${response.status()}`).toBeTruthy();
}
