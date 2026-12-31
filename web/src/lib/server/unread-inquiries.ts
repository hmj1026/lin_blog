import "server-only";
import { logger } from "@/lib/logger";
import { inquiryQueries } from "@/lib/server-queries";

/** 未讀聯絡筆數；只是輔助資訊，讀取失敗時只記錄並回傳 null。呼叫端須先檢查 `inquiries:manage`。 */
export async function loadUnreadInquiries(): Promise<number | null> {
  try {
    return await inquiryQueries.unreadCount();
  } catch {
    logger.error("admin.unread_count_failed", { code: "QUERY_FAILED" });
    return null;
  }
}
