import { uploadIdFromSrc } from "@/lib/media/upload-image";
import { getSiteUrl } from "@/lib/utils/url";

/** 連結指向本站上傳檔案時回傳 `/api/files/…` 路徑（相對路徑或本站完整網址），否則 null。 */
export function siteFilePath(value: unknown): string | null {
  // 先看路徑：一般連結不必讀站點網址
  if (typeof value !== "string" || !value.includes("/api/files/")) return null;
  const site = new URL(getSiteUrl());
  if (!URL.canParse(value, site)) return null;
  const url = new URL(value, site);
  return url.origin === site.origin && uploadIdFromSrc(url.pathname) ? url.pathname : null;
}
