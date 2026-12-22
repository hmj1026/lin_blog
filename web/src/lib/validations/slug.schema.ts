import { text } from "@/lib/validations/fields";
import { slugError } from "../../../scripts/slug-format";

/** 正式映像的唯讀腳本與應用程式共用同一份檢查。 */
export const slugSchema = text.superRefine((slug, ctx) => {
  const message = slugError(slug);
  if (message) ctx.addIssue({ code: "custom", message });
});

/** 分類與標籤的儲存值；文章由 use case 的 normalizeSlug 去除空白。 */
export const trimmedSlugSchema = slugSchema.transform((slug) => slug.trim());
export { slugError };
