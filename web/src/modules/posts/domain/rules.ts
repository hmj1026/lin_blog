import type { PostStatus } from "./post-status";

/**
 * 判斷一次文章異動是否可能改變公開頁內容
 *
 * @param before - 異動前狀態
 * @param after - 異動後狀態
 * @returns 只有草稿改草稿時為 `false`（編輯器自動儲存不應讓整站快取失效）
 */
export function changeAffectsPublicSite(before: PostStatus, after: PostStatus): boolean {
  return before !== "DRAFT" || after !== "DRAFT";
}

/**
 * 判斷文章是否可被閱讀
 *
 * @param input - 文章狀態資訊（含 `publishedAt`，用於排除尚未到發佈時間的文章）
 * @param params - 參數（是否允許閱讀草稿；可注入 `now` 以利測試）
 * @returns 是否可閱讀
 *
 * @remarks
 * 公開讀取（`allowDraft = false`）時，`PUBLISHED` 但 `publishedAt` 仍在未來的文章
 * 視為尚未公開，回傳 `false`，避免直接以「PUBLISHED + 未來時間」寫入的文章洩漏至
 * 公開頁面。`publishedAt` 為 `null` 時維持可讀（不因缺少時間而隱藏既有文章）。
 * 預覽模式（`allowDraft = true`）不套用此時間限制，讓後台可預覽尚未到時間的文章。
 *
 * @example
 * ```typescript
 * // 使用 Post class
 * const post = Post.fromData(data);
 * const canRead = post.canView(allowDraft);
 *
 * // 或使用此函式
 * const canRead = isReadablePost(
 *   { status: "PUBLISHED", deletedAt: null, publishedAt: new Date() },
 *   { allowDraft: false }
 * );
 * ```
 */
export function isReadablePost(
  input: { status: PostStatus; deletedAt: Date | null; publishedAt: Date | null },
  params: { allowDraft: boolean; now?: Date }
): boolean {
  if (input.deletedAt) return false;
  if (input.status === "PUBLISHED") {
    if (params.allowDraft) return true;
    const now = params.now ?? new Date();
    return !(input.publishedAt !== null && input.publishedAt > now);
  }
  if (params.allowDraft && input.status === "DRAFT") return true;
  return false;
}

/**
 * 寫入時的發布時間：成為已發布卻沒有時間就用當下，否則前台會排到最後；已有時間與其他狀態不變。
 * 只取到秒，與編輯頁欄位的精度相同，畫面帶回時才不會被當成修改。
 */
export function publishedAtOnSave<T extends Date | null | undefined>(status: PostStatus, publishedAt: T, now = new Date()): T | Date {
  return publishedAt || status !== "PUBLISHED" ? publishedAt : new Date(Math.floor(now.getTime() / 1000) * 1000);
}

/**
 * 寫入時沒有帶發布時間，要沿用的原時間。
 * 改為排程時只沿用未來的時間：過去的時間會讓下次排程檢查立即公開。
 */
export function keptPublishedAt(status: PostStatus, current: Date | null, now = new Date()): Date | null {
  return status === "SCHEDULED" && current && current <= now ? null : current;
}

/**
 * 後台顯示的文章狀態：已發佈但發布時間未到的文章前台看不到，視為已排程。
 * 只用於顯示，不改變儲存的狀態；篩選條件見 repository 的 `adminStatusWhere`。
 */
export function displayedPostStatus(
  post: { status: PostStatus; publishedAt: Date | null },
  now: Date = new Date()
): PostStatus {
  return post.status === "PUBLISHED" && post.publishedAt !== null && post.publishedAt > now ? "SCHEDULED" : post.status;
}
