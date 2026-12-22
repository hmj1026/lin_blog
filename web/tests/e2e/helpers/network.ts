import type { Page } from "@playwright/test";

/**
 * 等到不再有進行中的請求，供「沒有送出某個請求」的斷言使用。
 *
 * 不可用來判斷頁面已可互動：網路暫時閒置不代表 hydration 完成，請等待對應控制項可用。
 */
export async function waitForNoPendingRequests(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
}
