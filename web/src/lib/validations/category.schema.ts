import { trimmedSlugSchema } from "./slug.schema";
import { z } from "zod";

export const categorySchema = z.object({
  slug: trimmedSlugSchema,
  name: z.string().min(1, "分類名稱不能為空"),
  showInNav: z.boolean().optional(),
  navOrder: z.number().int().optional(),
});

