import { type Page } from "@playwright/test";
import { createPrismaClient } from "../../../src/lib/prisma-client";
import { DEFAULT_HOMEPAGE, fillAddedFields, type Homepage, type PageSwitches } from "../../../src/modules/site-appearance/domain/homepage";
import { loadDatabaseUrl } from "./db";
import { publishPage } from "./page-drafts";

/** 目前公開的首頁區塊與導覽，補齊後來加入的項目，才能原樣發布。 */
export function readableHomepage(row: { homeSections: unknown; navItems: unknown } | null): Homepage {
  return fillAddedFields({
    sections: (row?.homeSections ?? DEFAULT_HOMEPAGE.sections) as Homepage["sections"],
    navItems: (row?.navItems ?? DEFAULT_HOMEPAGE.navItems) as Homepage["navItems"],
  });
}

/** 以草稿流程公開指定的欄位，其餘首頁區塊與導覽維持目前內容；頁面需已登入。 */
export async function publishHomepage(page: Page, patch: Partial<Homepage>): Promise<void> {
  const prisma = createPrismaClient(loadDatabaseUrl());
  const row = await prisma.siteAppearance.findUnique({ where: { key: "default" } }).finally(() => prisma.$disconnect());
  await publishPage(page, "homepage", { ...readableHomepage(row), ...patch });
}

/** 直接公開頁面開關，首頁區塊與導覽維持目前內容；草稿流程另有測試。 */
export const setPageSwitches = (page: Page, switches: Partial<PageSwitches>) => publishHomepage(page, switches);
