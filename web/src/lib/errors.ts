import type { PublishField } from "@/modules/posts/domain/publish-check";

/** 同為 409 時讓畫面分辨原因的代碼。 */
export const VERSION_CONFLICT_CODE = "VERSION_CONFLICT";
/** 直接儲存時文章已公開；畫面改存成未發布的變更。 */
export const POST_PUBLIC_CODE = "POST_PUBLIC";
/** 儲存或發布變更時文章已不公開；須重新載入後直接儲存。 */
export const POST_NOT_PUBLIC_CODE = "POST_NOT_PUBLIC";
/** 發布時上架狀態和畫面以為的不同；須讓使用者看到目前狀態再決定。 */
export const PUBLISH_STATE_CHANGED_CODE = "PUBLISH_STATE_CHANGED";
export const MEDIA_DELETED_CODE = "MEDIA_DELETED";
/** 新指定的精選案例不是已公開的案例；畫面須移到案例欄位。 */
export const FEATURED_CASE_CODE = "FEATURED_CASE_UNAVAILABLE";
export const CASE_INDUSTRY_CODE = "CASE_INDUSTRY_REQUIRED";

export const PUBLISH_PROBLEM_CODES: Record<PublishField, string> = {
  title: "PUBLISH_TITLE",
  slug: "PUBLISH_SLUG",
  excerpt: "PUBLISH_EXCERPT",
  content: "PUBLISH_CONTENT",
  industry: CASE_INDUSTRY_CODE,
  casePeriod: "PUBLISH_CASE_PERIOD",
  metrics: "PUBLISH_METRICS",
};

export class ApiException extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function badRequest(message: string) {
  return new ApiException(message, 400);
}

export function notFoundError(message = "Not found") {
  return new ApiException(message, 404);
}

/** 建立因資源狀態衝突而無法完成的操作錯誤。 */
export function conflict(message: string) {
  return new ApiException(message, 409);
}

/** 草稿依據的公開版本已經過時；帶出目前版本號，確認時須原樣帶回。 */
export class PublicContentChanged extends ApiException {
  constructor(readonly publicRevision: number) {
    super("草稿建立後公開內容已經更新，發布會取代較新的公開內容", 428);
  }
}

export function internalError(message = "Internal error") {
  return new ApiException(message, 500);
}
