import { handleApiError, jsonError, jsonOk, requirePermission } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { requireSameOrigin } from "@/lib/server/same-origin";
import { siteSettingsQueries } from "@/lib/server-queries";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { NEWSLETTER_SECTION_FIELDS } from "@/modules/newsletter/client";
import { recordAuditEventSafely, changedFieldNames } from "@/lib/server/audit-safe";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";

export async function GET() {
  const settings = await siteSettingsQueries.getOrCreateDefault();
  return jsonOk(settings);
}

export async function PUT(request: Request) {
  const authError = await requirePermission("settings:manage");
  if (authError) return authError;

  try {
    const data = await readJsonObject(request);
    if (Object.hasOwn(data ?? {}, "newsletterEmailEnabled") || Object.hasOwn(data ?? {}, "newsletterRetentionDays")) {
      return jsonError("請使用訂閱管理設定寄信開關", 400);
    }
    if (NEWSLETTER_SECTION_FIELDS.some((field) => Object.hasOwn(data ?? {}, field))) {
      const configureError = await requirePermission("subscribers:configure");
      if (configureError) return configureError;
      const originError = requireSameOrigin(request);
      if (originError) return originError;
    }
    const updated = await siteSettingsUseCases.updateDefault(data, await revisionContext());
    revalidatePublicContent("settings.updated");
    // partial payload 僅含實際變動的欄位，記錄其欄位名讓稽核可辨識修改範圍（僅欄位名，不含值）。
    await recordAuditEventSafely({ action: "settings.updated", resourceType: "site-settings", resourceId: "default", summary: { changedFields: changedFieldNames(data) } });
    return jsonOk(updated);
  } catch (error: unknown) {
    return handleApiError(error);
  }
}
