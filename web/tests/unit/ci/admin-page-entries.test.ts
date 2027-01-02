import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { buildAdminNavigation, fixedPages, inquiryTabs } from "@/lib/admin-navigation";
import { PERMISSIONS } from "../../../prisma/permission-catalog";
import { SRC } from "./api-routes";

/** 不在選單與頁籤、由其他頁面進入的頁面，以及入口所在的頁面。新增項目前先確認入口確實存在。 */
const LINKED_FROM: Record<string, string> = {
  "/admin/tools/[id]": "/admin/tools",
  "/admin/posts/new": "/admin/posts",
  "/admin/posts/[id]": "/admin/posts",
  "/admin/cases/new": "/admin/cases",
  "/admin/cases/[id]": "/admin/cases",
  "/admin/inquiries/[id]": "/admin/inquiries",
  "/admin/analytics/posts/[postId]": "/admin/analytics",
};
/** 只保留給書籤使用、會轉到目前位置的舊網址。 */
const REDIRECTS = ["/admin/analytics/posts"];

const pages = readdirSync(path.join(SRC, "app/(admin)"), { recursive: true, encoding: "utf8" })
  .filter((file) => path.basename(file) === "page.tsx")
  .map((file) => `/${path.dirname(file).split(path.sep).join("/")}`);
const permissions = PERMISSIONS.map(({ key }) => key);
const entries = new Set([
  ...buildAdminNavigation(permissions).flatMap(({ tabs }) => tabs.map(({ href }) => href)),
  ...inquiryTabs(permissions).map(({ href }) => href),
  ...fixedPages(permissions).map(({ href }) => href),
]);

describe("後台頁面的入口", () => {
  it("每個頁面都能從選單、頁籤或相關頁面到達", () => {
    const unreachable = pages.filter((page) => !entries.has(page) && !entries.has(LINKED_FROM[page]) && !REDIRECTS.includes(page));
    expect(unreachable, "請加入 src/lib/admin-navigation.ts，或在 LINKED_FROM 註明由哪一頁進入").toEqual([]);
  });

  it("選單、頁籤與例外清單都指向存在的頁面", () => {
    expect([...entries, ...Object.keys(LINKED_FROM), ...REDIRECTS].filter((href) => !pages.includes(href))).toEqual([]);
  });
});
