import "server-only";

import { logger } from "@/lib/logger";
import { auditUseCases, type CreateAuditEvent } from "@/modules/audit";

export type SafeAuditEvent = Omit<CreateAuditEvent, "summary"> & { summary?: unknown };

/**
 * 以指定的操作者盡力寫入一筆紀錄；沒有登入者的操作（排程、登入）直接使用。
 * 失敗只留下固定的非敏感維運 metadata，絕不把摘要或原始例外寫入 log。
 */
export async function writeAuditEventSafely(event: SafeAuditEvent): Promise<boolean> {
  try {
    await auditUseCases.recordAuditEvent(event);
    return true;
  } catch {
    const { action, resourceType, resourceId } = event;
    logger.error("Audit event write failed", { action, resourceType, resourceId });
    return false;
  }
}
