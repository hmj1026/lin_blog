import "server-only";

import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import type { PublicationChange } from "@/modules/posts";

/** 文章與案例發布、排程、下架與改網址後留下紀錄；寫入失敗不影響已完成的儲存。 */
export async function recordPostChanges(resourceId: string, changes: PublicationChange[]): Promise<void> {
  for (const { action, summary } of changes) {
    await recordAuditEventSafely({ action, resourceType: "post", resourceId, summary });
  }
}
