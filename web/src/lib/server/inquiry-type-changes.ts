import "server-only";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";

/** 類型異動會改變公開表單：清除公開快取並稽核。 */
export async function inquiryTypeChanged(action: string, id: string): Promise<void> {
  revalidatePublicContent(action);
  await recordAuditEventSafely({ action, resourceType: "inquiry-type", resourceId: id });
}
