import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { privateNoStore } from "@/lib/server/private-no-store";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { readJsonObject } from "@/lib/server/read-json";
import { revisionContext } from "@/lib/server/revision-context";
import type { AuditAction } from "@/modules/audit";
import {
  PAGE_PUBLISH_PERMISSION, PublicContentChanged, isDraftPage, pageDraftUseCases, type DraftPage,
} from "@/modules/page-drafts";

type Context = { params: Promise<{ page: string }> };

export const dynamic = "force-dynamic";

/** 稽核沿用各頁直接更新時的名稱。 */
const PAGES: Record<DraftPage, { action: AuditAction; resourceType: string }> = {
  homepage: { action: "appearance.homepage_updated", resourceType: "site-appearance" },
  about: { action: "settings.about_updated", resourceType: "site-settings" },
};

/** 再次確認發布時須帶回目前的公開版本號。 */
const errors = {
  map(error: unknown) {
    if (error instanceof PublicContentChanged) {
      return jsonError(error.message, error.status, { "X-Public-Revision": String(error.publicRevision) });
    }
  },
};

/** 發布草稿；只有管理者可以。 */
export async function POST(request: Request, context: Context) {
  const { page } = await context.params;
  if (!isDraftPage(page)) return privateNoStore(jsonError("不支援的頁面", 404));
  return guardedRoute(request, PAGE_PUBLISH_PERMISSION, "admin.page_drafts.publish_failed", async () => {
    const payload = await readJsonObject(request);
    const { actorId } = await revisionContext();
    const { changedFields, publicRevision } = await pageDraftUseCases.publish(page, payload, actorId);
    const { action, resourceType } = PAGES[page];
    revalidatePublicContent(action);
    await recordAuditEventSafely({ action, resourceType, resourceId: "default", summary: { changedFields } });
    return jsonOk({ publicRevision });
  }, errors);
}
