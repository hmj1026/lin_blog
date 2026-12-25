const FALLBACK = "/admin";
/** 只用來解析相對路徑；結果的 origin 不同代表指向站外。 */
const BASE = "http://internal.invalid";

/**
 * 登入後導向的目的地：只接受本站 `/admin` 底下的路徑，其餘回 `/admin`。
 * 以正規化後的路徑判斷，`..` 與 `%2e%2e` 跳出後台的寫法一併擋下。
 */
export function safeAdminPath(from: string | null): string {
  // 瀏覽器會移除 Tab 與換行、把反斜線當斜線，這類輸入直接拒絕
  if (!from?.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(from)) return FALLBACK;
  const url = new URL(from, BASE);
  if (url.origin !== BASE || (url.pathname !== "/admin" && !url.pathname.startsWith("/admin/"))) return FALLBACK;
  return `${url.pathname}${url.search}${url.hash}`;
}
