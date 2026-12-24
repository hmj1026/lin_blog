import { z } from "zod";
import { jsonOk } from "@/lib/api-utils";
import { changedFieldNames, recordAuditEventSafely } from "@/lib/server/audit-safe";
import { guardedRoute } from "@/lib/server/inquiry-admin";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { readJsonObject } from "@/lib/server/read-json";
import { revisionContext } from "@/lib/server/revision-context";
import { inquirySettings } from "@/modules/inquiries";
import { siteSettingsUseCases } from "@/modules/site-settings";

export const dynamic = "force-dynamic";

/** 聯絡頁的發布、標題與說明仍存於站點設定並保留變更紀錄。 */
const pageSchema = z.object({
  showContact: z.boolean().optional(),
  contactTitle: z.string().max(200).optional(),
  contactDesc: z.string().max(2000).optional(),
});

export async function PUT(request: Request) {
  return guardedRoute(["settings:manage"], "admin.inquiries.settings_failed", async () => {
    const body = await readJsonObject(request);
    const { showContact, contactTitle, contactDesc, ...formSettings } = body;
    const page = pageSchema.parse(Object.fromEntries(
      Object.entries({ showContact, contactTitle, contactDesc }).filter(([, value]) => value !== undefined)
    ));

    // 表單設定先寫：驗證失敗時兩邊都不變
    if (Object.keys(formSettings).length > 0) await inquirySettings.update(formSettings);
    if (Object.keys(page).length > 0) await siteSettingsUseCases.updateDefault(page, await revisionContext());

    revalidatePublicContent("inquiry.settings_updated");
    await recordAuditEventSafely({
      action: "inquiry.settings_updated", resourceType: "site-settings", resourceId: "default",
      summary: { changedFields: changedFieldNames(body) },
    });
    return jsonOk(await inquirySettings.get());
  });
}
