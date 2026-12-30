import type { PublishField } from "@/modules/posts/client";

export type PostField = PublishField | "publishedAt";

export type FieldError = { field: PostField; message: string };

/** 欄位對應的可聚焦元素；內容欄依編輯模式而不同。 */
export function fieldElementId(field: PostField, allowRawHtml: boolean) {
  if (field === "content") return allowRawHtml ? "raw-html-editor" : "post-content";
  return field === "publishedAt" ? "post-published-at" : `post-${field}`;
}
