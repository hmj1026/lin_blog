import { jsonError } from "@/lib/api-utils";
import type { CsvValue } from "@/lib/csv";
import { formatTaipeiDate, formatTaipeiDateTime } from "@/lib/format";
import { auditedCsvExport, rejectCrossSiteExport } from "@/lib/server/admin-export";
import { EXPORT_PERMISSION, guardedRoute, INQUIRY_PERMISSION } from "@/lib/server/guarded-route";
import { inquiryHandling, toInquiryFilter, type InquiryRecord } from "@/modules/inquiries";
import { INQUIRY_DETAIL_FIELDS, INQUIRY_STATUS_LABELS, inquiryDetailText } from "@/modules/inquiries/client";

export const dynamic = "force-dynamic";

const TYPE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const HEADER = ["聯絡識別碼", "收件時間", "清除日期", "邀約類型", "狀態", "稱呼", "Email", "內容", "內部備註",
  ...INQUIRY_DETAIL_FIELDS.map(({ label }) => label)];

async function* toCsvRows(records: AsyncIterable<InquiryRecord>): AsyncGenerator<CsvValue[]> {
  for await (const record of records) {
    yield [
      record.id, formatTaipeiDateTime(record.createdAt), formatTaipeiDate(record.expiresAt), record.typeName,
      INQUIRY_STATUS_LABELS[record.status], record.name, record.email, record.message, record.note,
      ...INQUIRY_DETAIL_FIELDS.map((field) => inquiryDetailText(record.details, field)),
    ];
  }
}

/** GET — 依目前篩選匯出未到期且未刪除的資料。稽核寫入成功才開始輸出。 */
export async function GET(request: Request) {
  return guardedRoute(request, [INQUIRY_PERMISSION, EXPORT_PERMISSION], "admin.inquiries.export_failed", async () => {
    const foreign = rejectCrossSiteExport(request);
    if (foreign) return foreign;
    const params = new URL(request.url).searchParams;
    const type = params.get("type");
    // 不能把格式不符的條件當成未篩選，否則匯出範圍比預期大
    if (type && !TYPE_ID.test(type)) return jsonError("邀約類型參數不正確", 400);
    const status = params.get("status");
    const filter = toInquiryFilter({ status, typeId: type });
    if (status && !filter.status) return jsonError("狀態參數不正確", 400);
    return auditedCsvExport({
      audit: {
        action: "inquiry.exported", resourceType: "contact-inquiry",
        summary: {
          affectedCount: await inquiryHandling.exportCount(filter),
          filterStatus: filter.status ?? "ALL",
          filterTypeId: filter.typeId ?? "ALL",
        },
      },
      filenamePrefix: "inquiries",
      header: HEADER,
      rows: toCsvRows(inquiryHandling.exportRows(filter)),
      interruptedEvent: "admin.inquiries.export_interrupted",
    });
  });
}
