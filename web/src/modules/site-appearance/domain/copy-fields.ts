/** 首頁設定各區塊共用的文字與連結欄位。 */
import { z } from "zod";
import { text } from "@/lib/validations/fields";

export const copy = (max: number) => text.trim().max(max, `最多 ${max} 個字`);

/** 網址留空時由區塊決定去處（最新文章到文章總覽、生活靈感到生活總覽），其他區塊則不顯示該連結。 */
export function isSafeHref(href: string) {
  if (!href) return true;
  if (/[\\\s]/.test(href)) return false;
  if (href.startsWith("/")) return !href.startsWith("//");
  return /^(https:\/\/|mailto:)/i.test(href) && URL.canParse(href);
}

export const linkSchema = z.object({
  label: copy(40).refine(Boolean, "請填寫連結文字"),
  href: text.trim().refine(isSafeHref, "連結須為站內路徑、https 網址或 mailto"),
});

/** 草稿允許尚未填完。 */
export const draftLinkSchema = z.object({ label: copy(40), href: copy(2000) });
