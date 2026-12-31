import "server-only";
import { getActiveLayout } from "@/lib/server/storefront";
import { siteAppearanceQueries } from "@/lib/server-queries";

/** 公開的版面圖片；只有使用版面圖片的版型才需要讀取。 */
export async function getPagePlacements() {
  if ((await getActiveLayout()).layout !== "V9") return undefined;
  return (await siteAppearanceQueries.getLayoutContent()).placements;
}

export async function getPageImage(key: string) {
  return (await getPagePlacements())?.[key];
}
