import { jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { guardedRoute, INQUIRY_PERMISSION } from "@/lib/server/guarded-route";
import { readJsonObject } from "@/lib/server/read-json";
import type { AuditAction } from "@/modules/audit";
import { inquiryHandling } from "@/modules/inquiries";

// 公開快取不受影響：聯絡資料不顯示在公開頁
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** 稽核只記錄識別碼與狀態代碼。 */
const audit = (action: AuditAction, id: string, summary: Record<string, unknown> = {}) =>
  recordAuditEventSafely({ action, resourceType: "contact-inquiry", resourceId: id, summary });

export async function GET(request: Request, context: Context) {
  return guardedRoute(request, INQUIRY_PERMISSION, "admin.inquiries.detail_failed", async () => {
    const record = await inquiryHandling.detail((await context.params).id);
    // 送出識別碼只供防重複，不回傳（undefined 不會出現在 JSON）
    return jsonOk({ ...record, submissionId: undefined });
  });
}

/** `{ restore: true }` 還原已刪除的資料；否則更新狀態或內部備註。 */
export async function PATCH(request: Request, context: Context) {
  return guardedRoute(request, INQUIRY_PERMISSION, "admin.inquiries.update_failed", async () => {
    const { id } = await context.params;
    const body = await readJsonObject(request);
    if (body.restore === true) {
      const { updatedAt } = await inquiryHandling.restore(id);
      await audit("inquiry.restored", id);
      return jsonOk({ id, updatedAt });
    }
    const { updatedAt, ...result } = await inquiryHandling.update(id, body);
    await audit("inquiry.updated", id, result);
    return jsonOk({ id, status: result.toStatus, updatedAt });
  });
}

export async function DELETE(request: Request, context: Context) {
  return guardedRoute(request, INQUIRY_PERMISSION, "admin.inquiries.delete_failed", async () => {
    const { id } = await context.params;
    await inquiryHandling.remove(id);
    await audit("inquiry.deleted", id);
    return jsonOk({ id });
  });
}
