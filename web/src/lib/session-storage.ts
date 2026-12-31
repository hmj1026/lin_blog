import { logger } from "@/lib/logger";

/** 使用分頁的儲存空間；瀏覽器停用時記錄事件並回傳 undefined。 */
export function withSessionStorage<T>(unavailableEvent: string, operation: (storage: Storage) => T): T | undefined {
  try {
    return operation(window.sessionStorage);
  } catch (error) {
    logger.warn(unavailableEvent, { code: error instanceof Error ? error.name : "UNKNOWN" });
  }
}
