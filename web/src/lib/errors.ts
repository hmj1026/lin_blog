import type { PublishField } from "@/modules/posts/domain/publish-check";

/** 同為 409 時讓畫面分辨原因的代碼。 */
export const VERSION_CONFLICT_CODE = "VERSION_CONFLICT";
export const MEDIA_DELETED_CODE = "MEDIA_DELETED";
export const CASE_INDUSTRY_CODE = "CASE_INDUSTRY_REQUIRED";

export const PUBLISH_PROBLEM_CODES: Record<PublishField, string> = {
  title: "PUBLISH_TITLE",
  slug: "PUBLISH_SLUG",
  excerpt: "PUBLISH_EXCERPT",
  content: "PUBLISH_CONTENT",
  industry: CASE_INDUSTRY_CODE,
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

export function internalError(message = "Internal error") {
  return new ApiException(message, 500);
}
