import { error, requiredText } from "@/lib/validations/fields";
import { trimmedSlugSchema } from "./slug.schema";
import { z } from "zod";

export const tagSchema = z.object({
  slug: trimmedSlugSchema,
  name: requiredText(1, "標籤名稱不能為空"),
}, { error });

