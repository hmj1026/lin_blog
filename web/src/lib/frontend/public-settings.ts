import { siteSettingsQueries } from "@/lib/server-queries";

/**
 * 公開頁讀取設定失敗時仍可呈現文章。
 *
 * 只供不快取的 `/blog`、`/privacy` 使用：ISR 路由若回退，回退內容會被快取（ADR-0008）。
 */
export async function readPublicSettings() {
  try {
    return await siteSettingsQueries.getDefault();
  } catch (error) {
    console.error("讀取公開站點設定失敗", error);
    return null;
  }
}
