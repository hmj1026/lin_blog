import "server-only";
import { LAYOUT_COMPONENTS } from "@/components/layouts";
import type { PageTemplates } from "@/components/templates/types";
import { getActiveLayout } from "@/lib/server/storefront";
import type { SiteLayout } from "@/modules/site-appearance/client";

// 共用範本由呼叫端傳入，不在此匯入：Next 會讓匯入這個檔案的每一頁，載入所有匯入範本的瀏覽器程式。

/** 指定版型在某頁使用的範本；版型沒有提供時用傳入的共用範本。 */
export function resolveTemplate<K extends keyof PageTemplates>(layout: SiteLayout, page: K, shared: PageTemplates[K]): PageTemplates[K] {
  return LAYOUT_COMPONENTS[layout].templates?.[page] ?? shared;
}

/** 這次請求要顯示的版型在某頁使用的範本。 */
export async function getTemplate<K extends keyof PageTemplates>(page: K, shared: PageTemplates[K]) {
  return resolveTemplate((await getActiveLayout()).layout, page, shared);
}
