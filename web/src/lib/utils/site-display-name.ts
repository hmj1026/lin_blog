import { getSiteUrl } from "@/lib/utils/url";

/** 站點沒有名稱時保留可辨識的首頁連結與網站標題，不作為作者名稱。 */
export function siteDisplayName(name?: string | null) {
  return name?.trim() || new URL(getSiteUrl()).hostname;
}
