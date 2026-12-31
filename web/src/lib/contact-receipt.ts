import { withSessionStorage } from "@/lib/session-storage";

export const CONTACT_THANKS_PATH = "/contact/thanks";

const MESSAGE_KEY = "lin-blog:contact-thanks";
const UNAVAILABLE = "contact_receipt.storage_unavailable";

/** 把站方的成功訊息交給感謝頁，不含訪客填寫的內容。無法保存時回傳 false。 */
export const saveContactReceipt = (message: string): boolean =>
  withSessionStorage(UNAVAILABLE, (storage) => {
    storage.setItem(MESSAGE_KEY, message);
    return true;
  }) ?? false;

export const readContactReceipt = (): string | null => withSessionStorage(UNAVAILABLE, (storage) => storage.getItem(MESSAGE_KEY)) ?? null;
