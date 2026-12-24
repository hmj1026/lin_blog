import { jsonError } from "@/lib/api-utils";
import { csvResponse, type CsvValue } from "@/lib/csv";
import { formatTaipeiDate, formatTaipeiDateTime } from "@/lib/format";
import { logger } from "@/lib/logger";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { EXPORT_PERMISSION, guardedRoute, INQUIRY_PERMISSION } from "@/lib/server/inquiry-admin";
import { inquiryHandling, toInquiryFilter, type InquiryRecord } from "@/modules/inquiries";
import { INQUIRY_STATUS_LABELS } from "@/modules/inquiries/client";

export const dynamic = "force-dynamic";

const TYPE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const HEADER =["聯絡識別碼", "收件時間", "清除日期", "邀約類型", "狀態", "稱呼", "Email", "內容", "內部備註"];

async function* toCsvRows(records: AsyncIterable<InquiryRecord>): AsyncGenerator<CsvValue[]> {
  for await (const record of records) {
    yield [
      record.id, formatTaipeiDateTime(record.createdAt), formatTaipeiDate(record.expiresAt), record.typeName,
      INQUIRY_STATUS_LABELS[record.status], record.name, record.email, record.message, record.note,
    ];
  }
}

/** GET — 依目前篩選匯出未到期且未刪除的資料。稽核寫入成功才開始輸出。 */
export async function GET(request: Request) {
  return guardedRoute(request, [INQUIRY_PERMISSION, EXPORT_PERMISSION], "admin.inquiries.export_failed", async () => {
    // 其他網站不能讓管理者的瀏覽器發起匯出；舊瀏覽器不送此標頭
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") return jsonError("請從本站管理頁面操作", 403);
    const params = new URL(request.url).searchParams;
    const type = params.get("type");
    // 不能把格式不符的條件當成未篩選，否則匯出範圍比預期大
    if (type && !TYPE_ID.test(type)) return jsonError("邀約類型參數不正確", 400);
    const status = params.get("status");
    const filter = toInquiryFilter({ status, typeId: type });
    if (status && !filter.status) return jsonError("狀態參數不正確", 400);
    const recorded = await recordAuditEventSafely({
      action: "inquiry.exported", resourceType: "contact-inquiry", resourceId: "export",
      summary: {
        affectedCount: await inquiryHandling.exportCount(filter),
        filterStatus: filter.status ?? "ALL",
        filterTypeId: filter.typeId ?? "ALL",
      },
    });
    if (!recorded) return jsonError("無法寫入稽核紀錄，未匯出任何資料，請稍後再試", 500);
    return csvResponse(
      `inquiries-${formatTaipeiDate(new Date())}.csv`,
      HEADER,
      toCsvRows(inquiryHandling.exportRows(filter)),
      (code) => logger.error("admin.inquiries.export_interrupted", { code })
    );
  });
}
