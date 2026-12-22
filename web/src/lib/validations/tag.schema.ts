import { trimmedSlugSchema } from "./slug.schema";
import { z } from "zod";

export const tagSchema = z.object({
  slug: trimmedSlugSchema,
  name: z.string().min(1, "標籤名稱不能為空"),
});

