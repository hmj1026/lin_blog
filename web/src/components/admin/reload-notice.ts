import { withSessionStorage } from "@/lib/session-storage";

const KEY = "lin-blog:admin-reload-notice";
const UNAVAILABLE = "admin.reload_notice.storage_unavailable";

/** 操作完成後要整頁重新載入時，把結果交給載入後的頁面告知。 */
export const leaveReloadNotice = (message: string) =>
  withSessionStorage(UNAVAILABLE, (storage) => storage.setItem(KEY, message));

/** 取出上一次載入留下的結果，只能取得一次。 */
export const takeReloadNotice = () => withSessionStorage(UNAVAILABLE, (storage) => {
  const message = storage.getItem(KEY);
  storage.removeItem(KEY);
  return message;
}) ?? null;
