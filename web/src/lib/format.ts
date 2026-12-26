/**
 * 日期時間格式的唯一出處；伺服器跑 UTC、瀏覽器時區不一，因此一律換算成台北時間。
 * 其他檔案使用本地時區的 Date 方法會被 ESLint 擋下。
 */

const taipeiParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Taipei", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** 台北時間的 YYYY-MM-DD HH:mm:ss；不受伺服器或瀏覽器時區影響。 */
export function formatTaipeiDateTime(date: Date): string {
  const parts = Object.fromEntries(taipeiParts.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

/** `datetime-local` 欄位值，一律為台北時間；伺服器與瀏覽器時區不同時也不會偏移。 */
export const formatTaipeiDateTimeInput = (date: Date): string => formatTaipeiDateTime(date).replace(" ", "T");

/** 把 `datetime-local` 欄位值當作台北時間解讀；台灣沒有日光節約時間，固定 +08:00。 */
export const parseTaipeiDateTimeInput = (value: string): Date => new Date(`${value}+08:00`);

/** 台北時間的 YYYY-MM-DD。 */
export const formatTaipeiDate = (date: Date): string => formatTaipeiDateTime(date).slice(0, 10);

/** 台北時間的 HH:mm:ss。 */
export const formatTaipeiTime = (date: Date): string => formatTaipeiDateTime(date).slice(11);

/** 台北時間的西元年。 */
export const formatTaipeiYear = (date: Date): string => formatTaipeiDateTime(date).slice(0, 4);

/** UTC 的 YYYY-MM-DD；只用於以 UTC 為準的值（寄信配額週期、SQL DATE），不可用於顯示發布或建立時間。 */
export const utcDateKey = (date: Date): string => date.toISOString().slice(0, 10);
