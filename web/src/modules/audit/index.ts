import { createAuditUseCases } from "./application/use-cases";
import { auditRepositoryPrisma } from "./infrastructure/prisma/audit.repository.prisma";

export { AUDIT_RETENTION_DAYS } from "./application/use-cases";
export type { AuditActorSummary, AuditListItem, AuditQuery } from "./application/use-cases";
export type { CreateAuditEvent } from "./application/ports";
export { AUDIT_LEVELS, AUDIT_LEVEL_LABELS, type AuditAction, type AuditLevel } from "./domain/audit-actions";
export { AUDIT_RESOURCE_OPTIONS, SYSTEM_ACTOR_ID, UNKNOWN_ACCOUNT_ID, isAuditResourceType } from "./domain/audit-resources";

/** 生產環境 audit use case 組合根。 */
export const auditUseCases = createAuditUseCases({ repo: auditRepositoryPrisma });
