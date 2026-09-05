import "server-only";

import { logger } from "@/lib/logger";
import { auditUseCases } from "@/modules/audit";
import { newsletterUseCases } from "@/modules/newsletter";
import { postsUseCases } from "@/modules/posts";
import { createMaintenanceOrchestrator } from "./application/orchestrator";

/** 正式 maintenance composition root；Cron route 只依賴此單一 orchestrator。 */
export const maintenanceOrchestrator = createMaintenanceOrchestrator({
  publishScheduledPosts: (now) => postsUseCases.publishScheduledPosts(now),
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
  PENDING_SUBSCRIBER_RETENTION_DAYS,
  createMaintenanceOrchestrator,
} from "./application/orchestrator";
export type {
  MaintenanceJobName,
  MaintenanceResult,
} from "./application/orchestrator";
