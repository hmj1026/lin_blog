import { cuid, email, error, text } from "@/lib/validations/fields";
import { z } from "zod";

export const userSchema = z.object({
  email,
  name: text.optional(),
  roleId: cuid.optional(),
}, { error });
