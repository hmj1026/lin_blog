import type { PostStatus } from "./post-status";
import type { PostType } from "./post-type";
import { displayedPostStatus } from "./rules";

type PublicationState = { status: PostStatus; publishedAt: Date | null; slug: string; type: PostType };

/** 一次儲存造成的公開狀態或網址改變；摘要不含標題與內文。 */
export type PublicationChange = {
  action: "post.published" | "post.scheduled" | "post.unpublished" | "post.slug_changed";
  summary: Record<string, string>;
};

/**
 * 比較儲存前後，列出要留下紀錄的改變；新增文章時 `before` 為 `null`。
 *
 * 發布時間未到的「已發布」等同排程，時間一到就可讀、不再有任何寫入，因此在設定時記錄。
 */
export function publicationChanges(before: PublicationState | null, after: PublicationState, now = new Date()): PublicationChange[] {
  const from = before ? displayedPostStatus(before, now) : "DRAFT";
  const to = displayedPostStatus(after, now);
  const scope = after.type;
  const summary = { scope, ...(before ? { fromStatus: from } : {}), toStatus: to };
  const changes: PublicationChange[] = [];
  if (from !== to && from !== "DRAFT" && to !== "PUBLISHED") changes.push({ action: "post.unpublished", summary });
  if (from !== to && to === "PUBLISHED") changes.push({ action: "post.published", summary });
  const rescheduled = from !== to || before?.publishedAt?.getTime() !== after.publishedAt?.getTime();
  if (to === "SCHEDULED" && rescheduled) changes.push({ action: "post.scheduled", summary });
  if (before && before.slug !== after.slug) changes.push({ action: "post.slug_changed", summary: { scope } });
  return changes;
}
