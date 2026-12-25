import { createAuditUseCases } from "./application/use-cases";
import { auditRepositoryPrisma } from "./infrastructure/prisma/audit.repository.prisma";

export { AUDIT_RETENTION_DAYS } from "./application/use-cases";

/** 生產環境 audit use case 組合根。 */
export const auditUseCases = createAuditUseCases({ repo: auditRepositoryPrisma });
