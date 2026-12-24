import { z } from "zod";
import { error, flag, text } from "@/lib/validations/fields";
import type { PostType } from "./post-type";

/** 本檔不依賴資料庫，後台表單與伺服器共用同一套規則。 */

export const CASE_METRIC_LIMITS = { count: 6, name: 30, value: 20, period: 40, basis: 120, sourceNote: 300 } as const;
export const CASE_BRAND_NAME_LIMIT = 80;
export const SAMPLE_TITLE_MARKER = "【範例】";

/** 錯誤訊息只指出欄位，不帶入輸入內容：指標可能尚未獲准公開。 */
const field = (label: string, max: number) => text.trim().max(max, `指標${label}最多 ${max} 個字`).default("");

export const caseMetricSchema = z.object({
  name: field("名稱", CASE_METRIC_LIMITS.name),
  value: field("數值", CASE_METRIC_LIMITS.value),
  period: field("統計期間", CASE_METRIC_LIMITS.period),
  basis: field("口徑", CASE_METRIC_LIMITS.basis),
  sourceNote: field("來源備註", CASE_METRIC_LIMITS.sourceNote),
  public: flag.default(false),
}, { error });

/** 陣列順序即顯示順序。 */
export const caseMetricsSchema = z.array(caseMetricSchema, { error })
  .max(CASE_METRIC_LIMITS.count, `成果指標最多 ${CASE_METRIC_LIMITS.count} 筆`);

export const caseBrandNameSchema = text.trim()
  .max(CASE_BRAND_NAME_LIMIT, `品牌名稱最多 ${CASE_BRAND_NAME_LIMIT} 個字`)
  .transform((value) => value || null);

export type CaseMetric = z.infer<typeof caseMetricSchema>;

/** 可離開伺服器的指標欄位；來源備註與是否公開不在其中。 */
export type PublicCaseMetric = Pick<CaseMetric, "name" | "value" | "period" | "basis">;

export type PublicCaseInfo = {
  industry: { name: string; slug: string } | null;
  metrics: PublicCaseMetric[];
  /** 未選擇公開時為 null。 */
  brandName: string | null;
};

/** 資料庫中的 JSON；格式不符的項目略過，讀取不因此失敗。 */
export function parseStoredMetrics(value: unknown): CaseMetric[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = caseMetricSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

const PUBLIC_REQUIRED = ["name", "value", "period", "basis"] as const;
const isComplete = (metric: CaseMetric) => PUBLIC_REQUIRED.every((key) => metric[key].trim());

export function toPublicCaseInfo(post: {
  type: PostType;
  industry?: { name: string; slug: string; deletedAt: Date | null } | null;
  metrics?: unknown;
  brandName?: string | null;
  brandPublic?: boolean;
}): PublicCaseInfo | null {
  if (post.type !== "CASE") return null;
  const industry = post.industry && !post.industry.deletedAt ? { name: post.industry.name, slug: post.industry.slug } : null;
  return {
    industry,
    // 逐欄挑選：新增內部欄位時不會跟著公開
    metrics: parseStoredMetrics(post.metrics)
      .filter((metric) => metric.public && isComplete(metric))
      .map(({ name, value, period, basis }) => ({ name, value, period, basis })),
    brandName: post.brandPublic ? post.brandName?.trim() || null : null,
  };
}

/** 發布或排程前必須解決的問題；沒有問題時為空陣列。 */
export function casePublishProblems(post: { type: PostType; title: string; industryId: string | null; metrics: CaseMetric[] }): string[] {
  if (post.type !== "CASE") return [];
  const problems: string[] = [];
  if (!post.industryId) problems.push("案例需要選擇產業才能發布");
  if (post.title.includes(SAMPLE_TITLE_MARKER)) problems.push(`標題仍含「${SAMPLE_TITLE_MARKER}」，請先改寫內容`);
  post.metrics.forEach((metric, index) => {
    if (metric.public && !isComplete(metric)) problems.push(`第 ${index + 1} 筆指標要公開，請填寫名稱、數值、統計期間與口徑`);
  });
  return problems;
}

export type BrandMentionFields = { title: string; excerpt: string; content: string; seoTitle: string; seoDescription: string };

const MENTION_LABELS: Record<keyof BrandMentionFields, string> = {
  title: "標題", excerpt: "摘要", content: "內文", seoTitle: "SEO 標題", seoDescription: "SEO 說明",
};

/** 回傳出現品牌名稱的欄位名稱。標籤比對排除 `<` 與 `>`，避免大量未閉合符號造成回溯。 */
export function findBrandNameMentions(brandName: string, fields: BrandMentionFields): string[] {
  const needle = brandName.trim().toLowerCase();
  if (!needle) return [];
  const includes = (value: string) => value.toLowerCase().includes(needle);
  return (Object.keys(MENTION_LABELS) as Array<keyof BrandMentionFields>)
    .filter((key) => includes(fields[key]) || (key === "content" && includes(fields[key].replace(/<[^<>]*>/g, ""))))
    .map((key) => MENTION_LABELS[key]);
}
