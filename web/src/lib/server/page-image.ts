import "server-only";
import { getActiveLayout } from "@/lib/server/storefront";
import { siteAppearanceQueries } from "@/lib/server-queries";

/** 只有使用版面圖片的版型才需要讀取公開編排。 */
export async function getPageImage(key: string) {
  if ((await getActiveLayout()).layout !== "V9") return undefined;
  return (await siteAppearanceQueries.getLayoutContent()).placements[key];
}
