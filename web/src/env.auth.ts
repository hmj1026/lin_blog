import { error, requiredText } from "@/lib/validations/fields";
import { z } from "zod";

const authEnvSchema = z.object({
  NEXTAUTH_SECRET: requiredText(),
}, { error });

export const authEnv = authEnvSchema.parse({
  NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET,
});

