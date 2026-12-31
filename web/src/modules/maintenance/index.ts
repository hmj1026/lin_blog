import "server-only";

import { logger } from "@/lib/logger";
import { writeAuditEventSafely } from "@/lib/server/audit-write";
import { SYSTEM_ACTOR_ID, auditUseCases } from "@/modules/audit";
import { inquiryHandling } from "@/modules/inquiries";
import { newsletterUseCases, newsletterDeliveryUseCases, newsletterRecovery, newsletterBackfillPreview } from "@/modules/newsletter";
import { postsUseCases } from "@/modules/posts";
import { createMaintenanceOrchestrator } from "./application/orchestrator";

/** 到期排程改為已發布後逐篇留下紀錄；沒有登入者，操作者為系統。 */
async function publishScheduledPosts(now: Date) {
  const result = await postsUseCases.publishScheduledPosts(now);
  for (const { id, type } of result.published) {
    await writeAuditEventSafely({
      actorId: SYSTEM_ACTOR_ID, action: "post.published", resourceType: "post", resourceId: id,
      summary: { scope: type, fromStatus: "SCHEDULED", toStatus: "PUBLISHED" },
    });
  }
  return result;
}

/** 正式 maintenance composition root；Cron route 只依賴此單一 orchestrator。 */
export const maintenanceOrchestrator = createMaintenanceOrchestrator({
  purgeNewsletterPreviews: () => newsletterBackfillPreview.purgeExpired(),
  purgeNewsletterDeliveryMetadata: (take) => newsletterRecovery.purgeCompleted(take),
  dispatchNewsletter: () => newsletterDeliveryUseCases.run(),
  publishScheduledPosts,
  purgeExpiredInquiries: (now) => inquiryHandling.purgeExpired(now),
  purgeExpiredAuditEvents: (now) => auditUseCases.purgeExpiredAuditEvents(now),
  purgeExpiredPending: (params) =>
    newsletterUseCases.purgeExpiredPending(params),
  clearExpiredCredentials: (params) =>
    newsletterUseCases.clearExpiredCredentials(params),
  now: () => new Date(),
  warn: (event, context) => logger.warn(event, context),
});

export {
  MAINTENANCE_BATCH_SIZE,
  createMaintenanceOrchestrator,
} from "./application/orchestrator";
export type {
  MaintenanceJobName,
  MaintenanceResult,
} from "./application/orchestrator";
