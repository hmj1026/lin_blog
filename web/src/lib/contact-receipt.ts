import { logger } from "@/lib/logger";

export const CONTACT_THANKS_PATH = "/contact/thanks";

const MESSAGE_KEY = "lin-blog:contact-thanks";

/** 瀏覽器可能停用儲存空間。 */
function withStorage<T>(operation: (storage: Storage) => T): T | undefined {
  try {
    return operation(window.sessionStorage);
  } catch (error) {
    logger.warn("contact_receipt.storage_unavailable", { code: error instanceof Error ? error.name : "UNKNOWN" });
  }
}

/** 把站方的成功訊息交給感謝頁，不含訪客填寫的內容。無法保存時回傳 false。 */
export const saveContactReceipt = (message: string): boolean =>
  withStorage((storage) => {
    storage.setItem(MESSAGE_KEY, message);
    return true;
  }) ?? false;

export const readContactReceipt = (): string | null => withStorage((storage) => storage.getItem(MESSAGE_KEY)) ?? null;
