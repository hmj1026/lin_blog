import { POST_TYPES } from "@/modules/posts/domain/post-type";
import { caseBrandNameSchema, caseMetricsSchema, casePeriodSchema } from "@/modules/posts/domain/case-study";
import { cuid, error, flag, requiredText, text } from "@/lib/validations/fields";
import { slugSchema } from "./slug.schema";
import { altTextSchema } from "./alt-text";
import { PostStatus } from "@prisma/client";
import { z } from "zod";

/** 舊 API 允許省略秒數，補秒只用於驗證，輸出保留原字串。 */
const isoTimestamp = z.iso.datetime();
const timestamp = text.refine(value =>
  isoTimestamp.safeParse(value.replace(/(T\d{2}:\d{2})Z$/, "$1:00Z")).success, "Invalid datetime");

/** 空字串存為 null，前台改用標題。 */
const altText = (label: string) => altTextSchema(label).transform((value) => value || null).nullable().optional();
const coverImageAlt = altText("封面替代文字");

/**
 * 案例欄位。省略代表不變動，舊用戶端與舊匯出檔不會清掉既有資料。
 * 產業識別碼由 migration 產生，只限制長度；是否存在由寫入端確認。
 */
const caseFields = {
  metrics: caseMetricsSchema.optional(),
  brandName: caseBrandNameSchema.nullable().optional(),
  brandPublic: flag.optional(),
  casePeriod: casePeriodSchema.nullable().optional(),
  caseCoverImage: text.trim().transform((value) => value || null).nullable().optional(),
  caseCoverImageAlt: altText("案例封面替代文字"),
};
const industryId = text.max(40, "產業識別碼過長").nullable().optional();

/**
 * 文章資料庫 Schema (Zod)
 * 定義了文章的核心欄位與驗證規則
 */
export const postSchema = z.object({
  slug: slugSchema,
  title: requiredText(),
  excerpt: requiredText(),
  content: requiredText(),
  coverImage: text.nullable().optional(),
  coverImageAlt,
  readingTime: text.nullable().optional(),
  featured: flag.optional(),
  allowRawHtml: flag.optional(),
  showRawHtmlToc: flag.optional(),
  type: z.enum(POST_TYPES, { error: "類型必須為文章或實戰案例" }).optional(),
  status: z.enum(PostStatus, { error }).optional(),
  publishedAt: z.date({ error }).nullable().optional(),
  seoTitle: text.nullable().optional(),
  seoDescription: text.nullable().optional(),
  ogImage: text.nullable().optional(),
  authorId: cuid.nullable().optional(),
  categoryIds: z.array(cuid, { error }).optional(),
  tagIds: z.array(cuid, { error }).optional(),
  industryId,
  ...caseFields,
  // 樂觀鎖 token：前端載入文章時的 updatedAt，用於偵測並行更新衝突。
  expectedUpdatedAt: z.date({ error }).nullable().optional(),
}, { error });

/**
 * API 專用 schema：publishedAt 接受 ISO 字串或 null
 */
export const postApiSchema = z.object({
  slug: slugSchema,
  title: requiredText(1, "標題不能為空"),
  excerpt: requiredText(1, "摘要不能為空"),
  content: requiredText(1, "內容不能為空"),
  coverImage: text.nullable().optional(),
  coverImageAlt,
  readingTime: text.nullable().optional(),
  featured: flag.optional(),
  allowRawHtml: flag.optional(),
  showRawHtmlToc: flag.optional(),
  type: z.enum(POST_TYPES, { error: "類型必須為文章或實戰案例" }).optional(),
  status: z.enum(PostStatus, { error }).optional(),
  publishedAt: timestamp.nullable().optional(),
  seoTitle: text.nullable().optional(),
  seoDescription: text.nullable().optional(),
  ogImage: text.nullable().optional(),
  authorId: cuid.nullable().optional(),
  categoryIds: z.array(cuid, { error }).optional(),
  tagIds: z.array(cuid, { error }).optional(),
  industryId,
  ...caseFields,
  // 樂觀鎖 token（ISO 字串）：前端載入文章時的 updatedAt。
  updatedAt: timestamp.nullable().optional(),
}, { error });

/**
 * 公開中內容的未發布變更。必填欄位可以是空的，發布時才檢查；省略其他欄位代表不變動。
 * 狀態、精選與作者不屬於變更，帶入時忽略。
 */
export const postDraftContentSchema = postApiSchema
  .omit({ status: true, featured: true, authorId: true, updatedAt: true })
  .extend({
    slug: text,
    title: text,
    excerpt: text,
    content: text,
    publishedAt: timestamp.transform((value) => new Date(value)).nullable().optional(),
  });

export type PostApiInput = z.infer<typeof postApiSchema>;

/**
 * 匯入專用 schema：逐篇驗證匯入資料。
 * 必要欄位（slug/title/excerpt/content）不可為空；raw 旗標必須是布林值——
 * 非布林值會產生 validation error（而非被 truthy/falsy 靜默 coercion），符合匯入規格。
 */
export const importPostSchema = z.object({
  slug: slugSchema,
  categories: z.array(slugSchema, { error }).optional(),
  tags: z.array(slugSchema, { error }).optional(),
  title: requiredText(1, "標題不能為空"),
  excerpt: requiredText(1, "摘要不能為空"),
  content: requiredText(1, "內容不能為空"),
  coverImage: text.nullable().optional(),
  coverImageAlt,
  readingTime: text.nullable().optional(),
  featured: flag.optional(),
  type: z.enum(POST_TYPES, { error: "類型必須為文章或實戰案例" }).optional(),
  status: text.optional(),
  publishedAt: text.nullable().optional(),
  seoTitle: text.nullable().optional(),
  seoDescription: text.nullable().optional(),
  ogImage: text.nullable().optional(),
  allowRawHtml: flag.optional(),
  showRawHtmlToc: flag.optional(),
  /** 產業以代稱表示；null 代表沒有產業。 */
  industry: slugSchema.nullable().optional(),
  ...caseFields,
}, { error });

export type ImportPostInput = z.infer<typeof importPostSchema>;

/**
 * 將 API 輸入轉換為 Use Case 需要的格式
 * 主要處理日期字串轉 Date 物件
 * 
 * @param input - API 輸入資料
 * @returns 轉換後的文章資料
 */
export function parsePostApiInput(input: PostApiInput): z.infer<typeof postSchema> {
  const { updatedAt, ...rest } = input;
  return {
    ...rest,
    // 省略代表不變動，null 才是清空
    publishedAt: input.publishedAt === undefined ? undefined : input.publishedAt ? new Date(input.publishedAt) : null,
    expectedUpdatedAt: updatedAt ? new Date(updatedAt) : null,
  };
}
