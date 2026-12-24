import "server-only";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";

/** 邀約類型異動的稽核；公開快取由各路由清除。 */
export const auditInquiryType = (action: string, id: string) =>
  recordAuditEventSafely({ action, resourceType: "inquiry-type", resourceId: id });
