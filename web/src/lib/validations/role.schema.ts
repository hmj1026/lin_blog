import { error, requiredText } from "@/lib/validations/fields";
import { z } from "zod";

export const roleUpsertSchema = z.object({
  key: requiredText(),
  name: requiredText(),
  permissionKeys: z.array(requiredText(), { error }).default([]),
}, { error });

