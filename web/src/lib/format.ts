/**
 * 日期時間格式化工具函數
 * 統一後台頁面的日期顯示格式
 */

/**
 * 將數字補零至兩位數
 */
export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

const taipeiParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Taipei", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** 台北時間的 YYYY-MM-DD HH:mm:ss；不受伺服器或瀏覽器時區影響。 */
export function formatTaipeiDateTime(date: Date): string {
  const parts = Object.fromEntries(taipeiParts.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

/** 台北時間的 YYYY-MM-DD。 */
export const formatTaipeiDate = (date: Date): string => formatTaipeiDateTime(date).slice(0, 10);

/**
 * 格式化日期時間為 YYYY-MM-DD HH:mm:ss
 * 用於後台列表顯示
 */
export function formatDateTime(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mi = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

/**
 * 格式化日期為 YYYY-MM-DD
 * 用於簡易日期顯示
 */
export function formatDate(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * 格式化日期時間為 YYYY-MM-DDTHH:mm:ss
 * 用於 HTML datetime-local input
 */
export function formatLocalDateTimeInput(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mi = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}`;
}
