import { CATEGORY_PURPOSES } from "@/modules/posts/domain/category-purpose";
import { error, flag, integer, requiredText } from "@/lib/validations/fields";
import { trimmedSlugSchema } from "./slug.schema";
import { z } from "zod";

export const categorySchema = z.object({
  purpose: z.enum(CATEGORY_PURPOSES, "請選擇專業、生活或隱藏").optional(),
  slug: trimmedSlugSchema,
  name: requiredText(1, "分類名稱不能為空"),
  showInNav: flag.optional(),
  navOrder: integer.optional(),
}, { error });

