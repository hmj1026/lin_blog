import { getSiteUrl } from "@/lib/utils/url";
import { siteSettingsQueries } from "@/lib/server-queries";

/**
 * 公開頁讀取設定失敗時仍可呈現文章。
 *
 * 只供不快取的 `/blog` 使用：ISR 路由若回退，回退內容會被快取（ADR-0008）。
 */
export async function readPublicSettings() {
  try {
    return await siteSettingsQueries.getDefault();
  } catch (error) {
    console.error("讀取公開站點設定失敗", error);
    return null;
  }
}

/** 站點沒有名稱時保留可辨識的首頁連結與網站標題，不作為作者名稱。 */
export function siteDisplayName(name?: string | null) {
  return name?.trim() || new URL(getSiteUrl()).hostname;
}
