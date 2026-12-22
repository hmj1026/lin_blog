/** 僅允許站內路徑或已列入 Next.js 設定的 HTTPS 圖片來源。 */
export function isSiteImage(src: string) {
  if (/[\\\s]/.test(src)) return false;
  if (src.startsWith("/api/files/")) return /^\/api\/files\/[\w-]+$/.test(src);
  if (src.startsWith("/")) return !src.startsWith("//");
  return /^https:\/\/cdn\.linstar\.win\//.test(src) && URL.canParse(src);
}
