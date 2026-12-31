/** 可在瀏覽器使用的純規則與型別；不載入資料庫。 */
export {
  CASE_BRAND_NAME_LIMIT,
  CASE_METRIC_LIMITS,
  findBrandNameMentions,
  keepPrivate,
  SAMPLE_TITLE_MARKER,
  type CaseMetric,
  type PublicCaseInfo,
} from "./domain/case-study";
export { INDUSTRY_LIMITS, industryInputErrors, type IndustryInput } from "./domain/industry";
export { UNCATEGORIZED_CATEGORY } from "./domain/category-purpose";
export { POST_CHANGE_LABELS } from "./domain/post-change-labels";
export { publishProblems, type PublishField } from "./domain/publish-check";
export { newSlugError, nextAvailableSlug, normalizeSlug, slugFromTitle } from "./domain/slug";
