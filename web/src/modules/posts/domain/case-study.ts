import { z } from "zod";
import { error, flag, text } from "@/lib/validations/fields";
import { resolveCaseCover, type CaseCover } from "./case-cover";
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

export const casePeriodSchema = text.trim()
  .max(CASE_METRIC_LIMITS.period, `統計期間最多 ${CASE_METRIC_LIMITS.period} 個字`)
  .transform((value) => value || null);

export const ANONYMOUS_CASE_LABEL = "客戶名稱已匿名";

export type CaseMetric = z.infer<typeof caseMetricSchema>;

/** 可離開伺服器的指標欄位；來源備註與是否公開不在其中。 */
export type PublicCaseMetric = Pick<CaseMetric, "name" | "value" | "period" | "basis">;

export type PublicCaseInfo = {
  industry: { name: string; slug: string } | null;
  metrics: PublicCaseMetric[];
  /** 未選擇公開時為 null，前台標示 `ANONYMOUS_CASE_LABEL`。 */
  brandName: string | null;
  /** 列表、內頁與分享縮圖共用的封面；沒有任何圖片時為 null。 */
  cover: CaseCover | null;
  /** `cover` 是否為專用的案例封面，而不是退回的文章封面或內文圖片。 */
  ownCover?: boolean;
  /** 案例的資料期間；沒有公開指標時不輸出。 */
  period?: string | null;
};

/** 資料庫中的 JSON；格式不符的項目略過，讀取不因此失敗。 */
export function parseStoredMetrics(value: unknown): CaseMetric[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = caseMetricSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** 公開指標必填的欄位；期間另由案例填寫，口徑選填。 */
const REQUIRED = ["name", "value"] as const;
/** 訪客看得到的欄位。 */
const DISPLAYED = ["name", "value", "period", "basis"] as const;

export const missingMetricField = (metric: CaseMetric) => REQUIRED.find((key) => !metric[key].trim());

/** 前台顯示的期間：案例有填時優先，否則沿用該筆的舊期間。 */
export const displayedPeriod = (metric: CaseMetric, casePeriod?: string | null) => casePeriod?.trim() || metric.period.trim();

/** 公開指標的舊期間相同時可帶入為案例期間；沒有或彼此不同時為空字串。未公開指標的期間不帶入，以免隨案例期間公開。 */
export function sharedPeriod(metrics: CaseMetric[]) {
  const periods = new Set(metrics.filter((metric) => metric.public).map(({ period }) => period.trim()).filter(Boolean));
  return periods.size === 1 ? [...periods][0]! : "";
}

export function toPublicCaseInfo(post: {
  type: PostType;
  industry?: { name: string; slug: string; deletedAt: Date | null } | null;
  metrics?: unknown;
  brandName?: string | null;
  brandPublic?: boolean;
  casePeriod?: string | null;
} & Parameters<typeof resolveCaseCover>[0]): PublicCaseInfo | null {
  if (post.type !== "CASE") return null;
  const industry = post.industry && !post.industry.deletedAt ? { name: post.industry.name, slug: post.industry.slug } : null;
  // 逐欄挑選：新增內部欄位時不會跟著公開
  const metrics = parseStoredMetrics(post.metrics)
    .map((metric) => ({ ...metric, period: displayedPeriod(metric, post.casePeriod) }))
    .filter((metric) => metric.public && !missingMetricField(metric) && metric.period)
    .map(({ name, value, period, basis }) => ({ name, value, period, basis }));
  return {
    industry,
    metrics,
    brandName: post.brandPublic ? post.brandName?.trim() || null : null,
    cover: resolveCaseCover(post),
    ownCover: Boolean(post.caseCoverImage?.trim()),
    period: metrics.length ? post.casePeriod?.trim() || null : null,
  };
}

/** 儲存的指標中格式不符、讀取時略過的項目數。 */
export function countUnreadableMetrics(value: unknown): number {
  if (value === null || value === undefined) return 0;
  return Array.isArray(value) ? value.length - parseStoredMetrics(value).length : 1;
}

export type CaseDisclosure = { metrics?: CaseMetric[]; casePeriod?: string | null; brandName?: string | null; brandPublic?: boolean };

const withPeriod = (metrics: CaseMetric[], casePeriod?: string | null) =>
  metrics.map((metric) => ({ ...metric, period: displayedPeriod(metric, casePeriod) }));
const sameContent = (a: CaseMetric, b: CaseMetric) => DISPLAYED.every((key) => a[key].trim() === b[key].trim());

/**
 * 讓版本還原與匯入覆寫不比目前更公開：品牌名稱只有目前也公開且名稱相同時維持公開，
 * 指標只有目前存在顯示內容相同的公開指標時維持公開。`next` 省略的欄位代表沿用目前值；
 * 但指標帶有自己的期間、卻沒有案例期間時，是案例期間加入前的資料，須清空案例期間才不會標成目前的期間。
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
    if (next.casePeriod === undefined && next.metrics.some(({ period }) => period.trim())) result.casePeriod = null;
    const casePeriod = [result.casePeriod, next.casePeriod, current.casePeriod].find((period) => period !== undefined);
    const shown = withPeriod(next.metrics, casePeriod);
    const published = withPeriod(current.metrics, current.casePeriod).filter((metric) => metric.public);
    result.metrics = next.metrics.map((metric, index) => {
      if (!metric.public || published.some((item) => sameContent(item, shown[index]!))) return metric;
      hidden.push(`指標「${metric.name}」`);
      return { ...metric, public: false };
    });
  }
  return { changes: result, hidden };
}

export type BrandMentionFields = {
  title: string; excerpt: string; content: string; seoTitle: string; seoDescription: string;
  coverImageAlt?: string; metrics?: CaseMetric[]; caseCoverImageAlt?: string;
};

const MENTION_LABELS: Record<keyof BrandMentionFields, string> = {
  title: "標題", excerpt: "摘要", content: "內文", seoTitle: "搜尋標題", seoDescription: "搜尋描述",
  coverImageAlt: "封面替代文字", metrics: "公開指標", caseCoverImageAlt: "案例封面替代文字",
};

/** 回傳出現品牌名稱的欄位名稱。標籤比對排除 `<` 與 `>`，避免大量未閉合符號造成回溯。 */
export function findBrandNameMentions(brandName: string, fields: BrandMentionFields & { casePeriod?: string | null }): string[] {
  const needle = brandName.trim().toLowerCase();
  if (!needle) return [];
  const includes = (value: string) => value.toLowerCase().includes(needle);
  const texts: Record<keyof BrandMentionFields, string[]> = {
    title: [fields.title], excerpt: [fields.excerpt], content: [fields.content, fields.content.replace(/<[^<>]*>/g, "")],
    seoTitle: [fields.seoTitle], seoDescription: [fields.seoDescription], coverImageAlt: [fields.coverImageAlt ?? ""],
    // 只有公開的指標會出現在前台
    metrics: withPeriod(fields.metrics ?? [], fields.casePeriod).filter((metric) => metric.public).flatMap((metric) => DISPLAYED.map((key) => metric[key])),
    caseCoverImageAlt: [fields.caseCoverImageAlt ?? ""],
  };
  return (Object.keys(MENTION_LABELS) as Array<keyof BrandMentionFields>)
    .filter((key) => texts[key].some(includes))
    .map((key) => MENTION_LABELS[key]);
}

const isBrandHidden = (brand: { brandName?: string | null; brandPublic?: boolean }) => !brand.brandPublic || !brand.brandName?.trim();

/** 發布前台會標示匿名的案例前，提醒檢查名稱是否出現在其他地方；不匿名時為 null。 */
export function anonymousCaseWarning(brand: { brandName?: string | null; brandPublic?: boolean }, fields: Parameters<typeof findBrandNameMentions>[1]) {
  if (!isBrandHidden(brand)) return null;
  const places = findBrandNameMentions(brand.brandName ?? "", fields);
  const found = places.length ? `以下位置出現品牌名稱：${places.join("、")}。` : "";
  return {
    title: places.length ? "內容含有未公開的品牌名稱" : "客戶名稱不公開",
    description: `${found}前台會標示「${ANONYMOUS_CASE_LABEL}」。請檢查標題、內文與圖片是否出現客戶名稱，發布後訪客看得到。`,
  };
}

/** 版本還原與匯入草稿用的提醒；不含名稱本身。沒有未公開的名稱出現時回傳 null。 */
export function brandMentionWarning(brand: { brandName?: string | null; brandPublic?: boolean }, fields: Parameters<typeof findBrandNameMentions>[1]): string | null {
  if (brand.brandPublic) return null;
  const places = findBrandNameMentions(brand.brandName ?? "", fields);
  return places.length ? `內容含未公開的品牌名稱（${places.join("、")}）` : null;
}
