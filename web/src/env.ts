import "server-only";
import { email, error, optionalUrl, requiredText, text, url } from "@/lib/validations/fields";
import { z } from "zod";

const optionalNonEmptyString = text.optional().transform((value) => value?.trim() || undefined);
const optionalEmail = optionalNonEmptyString.pipe(email.optional());

/** 沿用 Number 轉型（含溢位），由各上傳欄位的上下限決定是否接受。 */
const uploadNumber = z.preprocess(Number, z.custom<number>(value => !Number.isNaN(value), "Expected number, received nan"));
const positiveUploadNumber = uploadNumber.check(z.gt(0, { error }));

const envSchema = z.object({
  // 環境識別
  NODE_ENV: z.enum(["development", "production", "test"], { error }).default("development"),
  APP_ENV: z.enum(["local", "staging", "production"], { error }).default("local"),
  
  // 資料庫與認證
  DATABASE_URL: url,
  NEXTAUTH_SECRET: requiredText(),
  CRON_SECRET: requiredText(),

  // 外部服務
  FIGMA_TOKEN: text.optional(),

  // reCAPTCHA v2（newsletter 訂閱表單，server-only secret；缺任一值時 adapter fail closed，不阻擋開機/建置）
  RECAPTCHA_SECRET_KEY: text.optional(),
  RECAPTCHA_ALLOWED_HOSTNAMES: text.optional(),

  // 只供公開隱私頁顯示；無效地址不顯示也不中斷全站載入。
  // 寄信設定（含此欄）由 newsletter 組合根以原始環境變數交 runtime resolver 嚴格驗證。
  NEWSLETTER_PRIVACY_EMAIL: optionalEmail.catch(undefined),

  // Storage
  STORAGE_PROVIDER: z.enum(["local", "memory", "s3", "r2", "gcs"], { error }).default("local"),
  STORAGE_LOCAL_ROOT_DIR: text.optional(),
  STORAGE_BUCKET: text.optional(),
  STORAGE_REGION: text.optional(),
  STORAGE_ENDPOINT: text.optional(),
  STORAGE_ACCESS_KEY_ID: text.optional(),
  STORAGE_SECRET_ACCESS_KEY: text.optional(),
  GCS_PROJECT_ID: text.optional(),
  GCS_CLIENT_EMAIL: text.optional(),
  GCS_PRIVATE_KEY: text.optional(),
  /** 單檔上傳大小上限（MB），預設 10MB */
  UPLOAD_MAX_FILE_SIZE_MB: positiveUploadNumber.default(10),
  /** 是否啟用圖片上傳壓縮（預設 true） */
  UPLOAD_IMAGE_COMPRESSION: z.coerce.boolean().default(true),
  /** 圖片最大寬度（預設 1920） */
  UPLOAD_IMAGE_MAX_WIDTH: positiveUploadNumber.default(1920),
  /** 圖片壓縮品質 0-100（預設 85） */
  UPLOAD_IMAGE_QUALITY: uploadNumber.check(z.gte(1, { error }), z.lte(100, { error })).default(85),
  
  // 後台流量報表（GA4、Search Console）；格式由 traffic-reports 模組判斷，有誤不阻擋啟動
  GOOGLE_SERVICE_ACCOUNT_KEY_BASE64: text.optional(),
  GA4_PROPERTY_ID: text.optional(),
  SEARCH_CONSOLE_SITE_URL: text.optional(),

  // 前端可見變數
  NEXT_PUBLIC_APP_ENV: z.enum(["local", "staging", "production"], { error }).default("local"),
  NEXT_PUBLIC_SITE_URL: optionalUrl,
  NEXT_PUBLIC_UPLOAD_BASE_URL: optionalUrl,

  // Analytics
  NEXT_PUBLIC_GA_ID: text.optional(),
  NEXT_PUBLIC_GTM_ID: text.optional(),
  NEXT_PUBLIC_FB_PIXEL_ID: text.optional(),
}, { error });

export const env = envSchema.parse({
  NODE_ENV: process.env.NODE_ENV,
  APP_ENV: process.env.APP_ENV,
  DATABASE_URL: process.env.DATABASE_URL,
  NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET,
  CRON_SECRET: process.env.CRON_SECRET,
  FIGMA_TOKEN: process.env.FIGMA_TOKEN,
  RECAPTCHA_SECRET_KEY: process.env.RECAPTCHA_SECRET_KEY,
  RECAPTCHA_ALLOWED_HOSTNAMES: process.env.RECAPTCHA_ALLOWED_HOSTNAMES,
  NEWSLETTER_PRIVACY_EMAIL: process.env.NEWSLETTER_PRIVACY_EMAIL,
  // Storage
  STORAGE_PROVIDER: process.env.STORAGE_PROVIDER,
  STORAGE_LOCAL_ROOT_DIR: process.env.STORAGE_LOCAL_ROOT_DIR,
  STORAGE_BUCKET: process.env.STORAGE_BUCKET,
  STORAGE_REGION: process.env.STORAGE_REGION,
  STORAGE_ENDPOINT: process.env.STORAGE_ENDPOINT,
  STORAGE_ACCESS_KEY_ID: process.env.STORAGE_ACCESS_KEY_ID,
  STORAGE_SECRET_ACCESS_KEY: process.env.STORAGE_SECRET_ACCESS_KEY,
  GCS_PROJECT_ID: process.env.GCS_PROJECT_ID,
  GCS_CLIENT_EMAIL: process.env.GCS_CLIENT_EMAIL,
  GCS_PRIVATE_KEY: process.env.GCS_PRIVATE_KEY,
  UPLOAD_MAX_FILE_SIZE_MB: process.env.UPLOAD_MAX_FILE_SIZE_MB,
  UPLOAD_IMAGE_COMPRESSION: process.env.UPLOAD_IMAGE_COMPRESSION,
  UPLOAD_IMAGE_MAX_WIDTH: process.env.UPLOAD_IMAGE_MAX_WIDTH,
  UPLOAD_IMAGE_QUALITY: process.env.UPLOAD_IMAGE_QUALITY,
  // 後台流量報表
  GOOGLE_SERVICE_ACCOUNT_KEY_BASE64: process.env.GOOGLE_SERVICE_ACCOUNT_KEY_BASE64,
  GA4_PROPERTY_ID: process.env.GA4_PROPERTY_ID,
  SEARCH_CONSOLE_SITE_URL: process.env.SEARCH_CONSOLE_SITE_URL,
  // Frontend
  NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_UPLOAD_BASE_URL: process.env.NEXT_PUBLIC_UPLOAD_BASE_URL,
  NEXT_PUBLIC_GA_ID: process.env.NEXT_PUBLIC_GA_ID,
  NEXT_PUBLIC_GTM_ID: process.env.NEXT_PUBLIC_GTM_ID,
  NEXT_PUBLIC_FB_PIXEL_ID: process.env.NEXT_PUBLIC_FB_PIXEL_ID,
});

// 環境判斷 helpers
export const isDev = env.APP_ENV !== "production";
export const isProd = env.APP_ENV === "production";
export const isLocal = env.APP_ENV === "local";
export const isTest = env.NODE_ENV === "test";
