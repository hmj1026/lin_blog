import { jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { guardedRoute, INQUIRY_PERMISSION } from "@/lib/server/inquiry-admin";
import { inquiryNotification } from "@/modules/inquiries";

// 公開快取不受影響：通知結果只在後台顯示
export const dynamic = "force-dynamic";

/** POST — 重寄管理通知。 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return guardedRoute(request, [INQUIRY_PERMISSION], "admin.inquiries.notify_failed", async () => {
    const { id } = await context.params;
    const notifyStatus = await inquiryNotification.resend(id);
    await recordAuditEventSafely({
      action: "inquiry.notification_resent", resourceType: "contact-inquiry", resourceId: id,
      summary: { toStatus: notifyStatus },
    });
    return jsonOk({ notifyStatus });
  });
}
