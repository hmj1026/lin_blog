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

/** 儲存的指標中格式不符、讀取時略過的項目數。 */
export function countUnreadableMetrics(value: unknown): number {
  if (value === null || value === undefined) return 0;
  return Array.isArray(value) ? value.length - parseStoredMetrics(value).length : 1;
}

export type CaseDisclosure = { metrics?: CaseMetric[]; brandName?: string | null; brandPublic?: boolean };

const sameContent = (a: CaseMetric, b: CaseMetric) => PUBLIC_REQUIRED.every((key) => a[key].trim() === b[key].trim());

/**
 * 讓版本還原與匯入覆寫不比目前更公開：品牌名稱只有目前也公開且名稱相同時維持公開，
 * 指標只有目前存在內容相同的公開指標時維持公開。`next` 省略的欄位代表沿用目前值。
 * `hidden` 列出因此改為不公開的項目。
 */
export function keepPrivate(next: CaseDisclosure, current: Required<CaseDisclosure>) {
  const hidden: string[] = [];
  const result: CaseDisclosure = {};
  const name = (next.brandName === undefined ? current.brandName : next.brandName)?.trim() ?? "";
  const stillPublic = current.brandPublic && (current.brandName?.trim() ?? "") === name;
  if ((next.brandPublic ?? current.brandPublic) && !stillPublic) {
    result.brandPublic = false;
    if (name) hidden.push("品牌名稱");
  }
  if (next.metrics) {
    result.metrics = next.metrics.map((metric) => {
      if (!metric.public || current.metrics.some((item) => item.public && sameContent(item, metric))) return metric;
      hidden.push(`指標「${metric.name}」`);
      return { ...metric, public: false };
    });
  }
  return { changes: result, hidden };
}

/** 發布或排程前必須解決的問題；沒有問題時為空陣列。 */
export function casePublishProblems(
  post: { type: PostType; title: string; industryId: string | null; metrics: CaseMetric[] },
  industryMessage = "案例需要選擇產業才能發布",
): string[] {
  if (post.type !== "CASE") return [];
  const problems: string[] = [];
  if (!post.industryId) problems.push(industryMessage);
  if (post.title.includes(SAMPLE_TITLE_MARKER)) problems.push(`標題仍含「${SAMPLE_TITLE_MARKER}」，請先改寫內容`);
  post.metrics.forEach((metric, index) => {
    if (metric.public && !isComplete(metric)) problems.push(`第 ${index + 1} 筆指標要公開，請填寫名稱、數值、統計期間與口徑`);
  });
  return problems;
}

export type BrandMentionFields = {
  title: string; excerpt: string; content: string; seoTitle: string; seoDescription: string;
  coverImageAlt?: string; metrics?: CaseMetric[];
};

const MENTION_LABELS: Record<keyof BrandMentionFields, string> = {
  title: "標題", excerpt: "摘要", content: "內文", seoTitle: "SEO 標題", seoDescription: "SEO 說明",
  coverImageAlt: "封面替代文字", metrics: "公開指標",
};

/** 回傳出現品牌名稱的欄位名稱。標籤比對排除 `<` 與 `>`，避免大量未閉合符號造成回溯。 */
export function findBrandNameMentions(brandName: string, fields: BrandMentionFields): string[] {
  const needle = brandName.trim().toLowerCase();
  if (!needle) return [];
  const includes = (value: string) => value.toLowerCase().includes(needle);
  const texts: Record<keyof BrandMentionFields, string[]> = {
    title: [fields.title], excerpt: [fields.excerpt], content: [fields.content, fields.content.replace(/<[^<>]*>/g, "")],
    seoTitle: [fields.seoTitle], seoDescription: [fields.seoDescription], coverImageAlt: [fields.coverImageAlt ?? ""],
    // 只有公開的指標會出現在前台
    metrics: (fields.metrics ?? []).filter((metric) => metric.public).flatMap((metric) => PUBLIC_REQUIRED.map((key) => metric[key])),
  };
  return (Object.keys(MENTION_LABELS) as Array<keyof BrandMentionFields>)
    .filter((key) => texts[key].some(includes))
    .map((key) => MENTION_LABELS[key]);
}

/** 批次發布與匯入用的提醒；不含名稱本身。沒有未公開的名稱出現時回傳 null。 */
export function brandMentionWarning(brand: { brandName?: string | null; brandPublic?: boolean }, fields: BrandMentionFields): string | null {
  if (brand.brandPublic) return null;
  const places = findBrandNameMentions(brand.brandName ?? "", fields);
  return places.length ? `內容含未公開的品牌名稱（${places.join("、")}）` : null;
}
