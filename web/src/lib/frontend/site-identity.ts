/** 僅允許站內路徑或已列入 Next.js 設定的 HTTPS 圖片來源。 */
export function isSiteImage(src: string) {
  if (/[\\\s]/.test(src)) return false;
  if (src.startsWith("/api/files/")) return /^\/api\/files\/[\w-]+$/.test(src);
  if (src.startsWith("/")) return !src.startsWith("//");
  return /^https:\/\/cdn\.linstar\.win\//.test(src) && URL.canParse(src);
}

/** 站外圖片不能經圖片最佳化端點，直接載入原網址；上傳的檔案已壓縮過，也不再轉換。 */
export const skipsImageOptimizer = (src: string) => src.startsWith("/api/files/") || !isSiteImage(src);

/** 公開作者僅取站點欄位，避免把帳號資料送到前端。 */
export function publicAuthor(settings?: {
  siteName?: string | null;
  authorName?: string | null;
  authorTitle?: string | null;
  authorAvatar?: string | null;
} | null) {
  return {
    name: settings?.authorName?.trim() || settings?.siteName?.trim() || "",
    title: settings?.authorTitle?.trim() || null,
    avatar: settings?.authorAvatar || null,
  };
}
