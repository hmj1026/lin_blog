import "server-only";

import { logger } from "@/lib/logger";
import { auditUseCases } from "@/modules/audit";
import { inquiryHandling } from "@/modules/inquiries";
import { newsletterUseCases, newsletterDeliveryUseCases, newsletterRecovery, newsletterBackfillPreview } from "@/modules/newsletter";
import { postsUseCases } from "@/modules/posts";
import { createMaintenanceOrchestrator } from "./application/orchestrator";

/** 正式 maintenance composition root；Cron route 只依賴此單一 orchestrator。 */
export const maintenanceOrchestrator = createMaintenanceOrchestrator({
  purgeNewsletterPreviews: () => newsletterBackfillPreview.purgeExpired(),
  purgeNewsletterDeliveryMetadata: (take) => newsletterRecovery.purgeCompleted(take),
  dispatchNewsletter: () => newsletterDeliveryUseCases.run(),
  publishScheduledPosts: (now) => postsUseCases.publishScheduledPosts(now),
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
