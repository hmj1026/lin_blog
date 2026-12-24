import "server-only";
import { revalidatePath } from "next/cache";
import { logger } from "@/lib/logger";
import { invalidateSlugRedirects } from "@/lib/slug-redirect-cache";

/**
 * 公開內容異動後讓整站公開頁一起失效（ADR-0008）。
 *
 * 每個公開頁都含最新／熱門文章、導覽分類與站點設定，任何公開異動實際上影響所有頁面。
 * 失效失敗只記錄、不外拋：資料已寫入，回 500 會誤導管理者重送；內容仍會在重新驗證週期內收斂。
 *
 * @param reason - 觸發來源，僅供日誌辨識，不可放入使用者資料。
 */
export function revalidatePublicContent(reason: string): void {
  // 目的內容的公開狀態可能改變，轉址對照表一起失效
  invalidateSlugRedirects();
  try {
    revalidatePath("/", "layout");
  } catch (error) {
    logger.error("public_cache.revalidate_failed", {
      code: error instanceof Error ? error.name : "UNKNOWN",
      reason,
    });
  }
}
