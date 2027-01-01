import { uploadIdFromSrc } from "@/lib/media/upload-image";
import { getSiteUrl } from "@/lib/utils/url";

/** 同一站台的 http／https 與 www 寫法視為相同；非預設連接埠仍須一致。 */
const siteOf = (url: URL) => /^https?:$/.test(url.protocol) ? `${url.hostname.replace(/^www\./, "")}:${url.port}` : null;

/** 連結指向本站上傳檔案時回傳 `/api/files/…` 路徑（相對路徑或本站完整網址），否則 null。 */
export function siteFilePath(value: unknown): string | null {
  // 先看路徑：一般連結不必讀站點網址
  if (typeof value !== "string" || !value.includes("/api/files/")) return null;
  const site = new URL(getSiteUrl());
  if (!URL.canParse(value, site)) return null;
  const url = new URL(value, site);
  const path = url.pathname.replace(/\/$/, "");
  return siteOf(url) === siteOf(site) && uploadIdFromSrc(path) ? path : null;
}
