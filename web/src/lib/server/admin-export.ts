import "server-only";
import { jsonError } from "@/lib/api-utils";
import { csvResponse, type CsvValue } from "@/lib/csv";
import { formatTaipeiDate } from "@/lib/format";
import { logger } from "@/lib/logger";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import type { AuditAction } from "@/modules/audit";

/** 其他網站不能讓管理者的瀏覽器發起匯出；舊瀏覽器不送此標頭。 */
export function rejectCrossSiteExport(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  return site && site !== "same-origin" && site !== "none" ? jsonError("請從本站管理頁面操作", 403) : null;
}

/** 個資匯出共用流程：稽核寫入成功才開始輸出 CSV。摘要只放條件與筆數。 */
export async function auditedCsvExport(options: {
  audit: { action: AuditAction; resourceType: string; summary: Record<string, string | number | boolean> };
  filenamePrefix: string;
  header: string[];
  rows: AsyncIterable<CsvValue[]>;
  interruptedEvent: string;
}): Promise<Response> {
  const recorded = await recordAuditEventSafely({ ...options.audit, resourceId: "export" });
  if (!recorded) return jsonError("無法寫入稽核紀錄，未匯出任何資料，請稍後再試", 500);
  return csvResponse(
    `${options.filenamePrefix}-${formatTaipeiDate(new Date())}.csv`,
    options.header,
    options.rows,
    (code) => logger.error(options.interruptedEvent, { code })
  );
}
