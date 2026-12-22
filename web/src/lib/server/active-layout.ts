import "server-only";
import { cache } from "react";
import { getPreviewLayout } from "@/lib/server/draft-preview";
import { siteAppearanceQueries } from "@/lib/server-queries";

/**
 * 這次請求要顯示的版型：管理者的預覽優先，其餘使用目前啟用的版型。
 *
 * 讀取失敗直接拋錯，不回退成預設版型：回退結果會被快取成正常頁面（ADR-0008）。
 */
export const getActiveLayout = cache(async () => {
  const preview = await getPreviewLayout();
  return preview
    ? { layout: preview, previewing: true }
    : { layout: await siteAppearanceQueries.getLayout(), previewing: false };
});
