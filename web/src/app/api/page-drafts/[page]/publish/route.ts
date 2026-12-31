import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { privateNoStore } from "@/lib/server/private-no-store";
import { publicContentChangedErrors } from "@/lib/server/public-content-changed";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { readJsonObject } from "@/lib/server/read-json";
import { revisionContext } from "@/lib/server/revision-context";
import type { AuditAction } from "@/modules/audit";
import {
  PAGE_PUBLISH_PERMISSION, isDraftPage, pageDraftUseCases, type DraftPage,
} from "@/modules/page-drafts";

type Context = { params: Promise<{ page: string }> };

export const dynamic = "force-dynamic";

/** 稽核沿用各頁直接更新時的名稱。 */
const PAGES: Record<DraftPage, { action: AuditAction; resourceType: string; resourceId: string }> = {
  homepage: { action: "appearance.homepage_updated", resourceType: "site-appearance", resourceId: "default" },
  about: { action: "settings.about_updated", resourceType: "site-settings", resourceId: "default" },
  collaboration: { action: "page.collaboration_updated", resourceType: "site-page", resourceId: "collaboration" },
  services: { action: "page.services_updated", resourceType: "site-page", resourceId: "services" },
};

/** 發布草稿；只有管理者可以。 */
export async function POST(request: Request, context: Context) {
  const { page } = await context.params;
  if (!isDraftPage(page)) return privateNoStore(jsonError("不支援的頁面", 404));
  return guardedRoute(request, PAGE_PUBLISH_PERMISSION, "admin.page_drafts.publish_failed", async () => {
    const payload = await readJsonObject(request);
    const { actorId } = await revisionContext();
    const { changedFields, placementKeys, publicRevision, layoutChange } = await pageDraftUseCases.publish(page, payload, actorId);
    revalidatePublicContent(PAGES[page].action);
    // 版型變更另有一筆帶前後名稱的紀錄，發布紀錄不重複列出
    const fields = layoutChange ? changedFields.filter((field) => field !== "layout") : changedFields;
    if (!layoutChange || fields.length > 0) {
      await recordAuditEventSafely({ ...PAGES[page], summary: { changedFields: fields, ...(placementKeys && { placementKeys }) } });
    }
    if (layoutChange) {
      await recordAuditEventSafely({
        ...PAGES[page], action: "appearance.layout_changed",
        summary: { fromLayout: layoutChange.from, toLayout: layoutChange.to },
      });
    }
    return jsonOk({ publicRevision });
  }, publicContentChangedErrors);
}
