import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonError, jsonOk, requirePermission } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { siteSettingsQueries } from "@/lib/server-queries";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { PAGE_SWITCH_KEYS } from "@/modules/site-appearance/client";
import { NEWSLETTER_SECTION_FIELDS } from "@/modules/newsletter/client";
import { recordAuditEventSafely, changedFieldNames } from "@/lib/server/audit-safe";
import { revisionContext } from "@/lib/server/revision-context";
import { revalidatePublicContent } from "@/lib/server/public-cache";

export async function GET() {
  const settings = await siteSettingsQueries.getOrCreateDefault();
  // 這個端點不需登入，只回傳站點層級的設定；「關於我」的內容由它自己的頁面提供，未啟用時不可外洩
  return jsonOk({
    ...settings,
    aboutTitle: undefined, aboutContent: undefined, aboutSeoTitle: undefined, aboutSeoDescription: undefined,
    aboutExcerpt: undefined, aboutPortrait: undefined, aboutPortraitAlt: undefined,
  });
}

export async function PUT(request: Request) {
  return guardedRoute(request, "settings:manage", "admin.site_settings.update_failed", async () => {
    const data = await readJsonObject(request);
    if (Object.hasOwn(data ?? {}, "newsletterEmailEnabled") || Object.hasOwn(data ?? {}, "newsletterRetentionDays")) {
      return jsonError("請使用訂閱管理設定寄信開關", 400);
    }
    if (PAGE_SWITCH_KEYS.some((key) => Object.hasOwn(data ?? {}, key))) {
      return jsonError("請在外觀與首頁修改導覽、頁首與頁尾的開關，並隨首頁草稿發布", 400);
    }
    if (NEWSLETTER_SECTION_FIELDS.some((field) => Object.hasOwn(data ?? {}, field))) {
      const configureError = await requirePermission("subscribers:configure");
      if (configureError) return configureError;
    }
    const updated = await siteSettingsUseCases.updateDefault(data, await revisionContext());
    revalidatePublicContent("settings.updated");
    // partial payload 僅含實際變動的欄位，記錄其欄位名讓稽核可辨識修改範圍（僅欄位名，不含值）。
    await recordAuditEventSafely({ action: "settings.updated", resourceType: "site-settings", resourceId: "default", summary: { changedFields: changedFieldNames(data) } });
    return jsonOk(updated);
  });
}
