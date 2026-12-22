import { cuid, email, error, requiredText, text } from "@/lib/validations/fields";
import { z } from "zod";

export const adminUserCreateSchema = z.object({
  email,
  password: requiredText(6),
  name: text.optional(),
  roleId: cuid,
}, { error });

export const adminUserUpdateSchema = z.object({
  email,
  password: requiredText(6).optional(),
  name: text.optional().nullable(),
  roleId: cuid,
}, { error });
