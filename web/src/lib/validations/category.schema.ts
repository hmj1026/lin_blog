import { error, flag, integer, requiredText } from "@/lib/validations/fields";
import { trimmedSlugSchema } from "./slug.schema";
import { z } from "zod";

export const categorySchema = z.object({
  slug: trimmedSlugSchema,
  name: requiredText(1, "分類名稱不能為空"),
  showInNav: flag.optional(),
  navOrder: integer.optional(),
}, { error });

