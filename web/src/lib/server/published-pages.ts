import "server-only";
import { cache } from "react";
import { postsQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { NAV_ITEM_PATHS, type NavItemKey } from "@/modules/site-appearance/client";

/** 導覽可以指向的頁面。`blog` 為 false 只表示不列入導覽，文章總覽本身永遠可以開啟。 */
export const getPublishedPages = cache(async (): Promise<Record<NavItemKey, boolean>> => {
  const [settings, cases, collaboration] = await Promise.all([
    siteSettingsQueries.getDefault(),
    postsQueries.listPublishedPostsPaginated({ page: 1, pageSize: 1, type: "CASE" }),
    sitePagesQueries.getCollaboration(),
  ]);
  return {
    blog: settings?.showBlogLink ?? true,
    about: settings?.showAbout ?? false,
    cases: (settings?.showCases ?? true) && cases.pagination.total > 0,
    collaboration: collaboration.published,
    contact: settings?.showContact ?? false,
  };
});

/** 連結是否指向尚未發布、會回應 404 的內建頁面。 */
export function isUnpublishedPage(href: string, pages: Record<NavItemKey, boolean>) {
  return (["about", "cases", "collaboration", "contact"] as const).some((key) => NAV_ITEM_PATHS[key] === href && !pages[key]);
}
