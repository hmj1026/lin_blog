import { error, optionalUrl, text } from "@/lib/validations/fields";
import { z } from "zod";

const publicEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"], { error }).default("development"),
  NEXT_PUBLIC_APP_ENV: z.enum(["local", "staging", "production"], { error }).default("local"),
  NEXT_PUBLIC_SITE_URL: optionalUrl,
  NEXT_PUBLIC_UPLOAD_BASE_URL: optionalUrl,
  NEXT_PUBLIC_GA_ID: text.optional(),
  NEXT_PUBLIC_GTM_ID: text.optional(),
  NEXT_PUBLIC_FB_PIXEL_ID: text.optional(),

  // reCAPTCHA v2 public site key（newsletter 訂閱表單，前端可見；缺少時前端不渲染 CAPTCHA widget）
  NEXT_PUBLIC_RECAPTCHA_SITE_KEY: text.optional(),
}, { error });

export const publicEnv = publicEnvSchema.parse({
  NODE_ENV: process.env.NODE_ENV,
  NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_UPLOAD_BASE_URL: process.env.NEXT_PUBLIC_UPLOAD_BASE_URL,
  NEXT_PUBLIC_GA_ID: process.env.NEXT_PUBLIC_GA_ID,
  NEXT_PUBLIC_GTM_ID: process.env.NEXT_PUBLIC_GTM_ID,
  NEXT_PUBLIC_FB_PIXEL_ID: process.env.NEXT_PUBLIC_FB_PIXEL_ID,
  NEXT_PUBLIC_RECAPTCHA_SITE_KEY: process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY,
});

