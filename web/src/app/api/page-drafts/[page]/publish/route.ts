import { handleApiError, jsonError, jsonOk } from "@/lib/api-utils";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { privateNoStore } from "@/lib/server/private-no-store";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { readJsonObject } from "@/lib/server/read-json";
import { revisionContext } from "@/lib/server/revision-context";
import {
  PAGE_PUBLISH_PERMISSION, PublicContentChanged, isDraftPage, pageDraftUseCases, type DraftPage,
} from "@/modules/page-drafts";

type Context = { params: Promise<{ page: string }> };

export const dynamic = "force-dynamic";

/** 稽核沿用各頁直接更新時的名稱。 */
const PAGES: Record<DraftPage, { action: string; resourceType: string }> = {
  homepage: { action: "appearance.homepage_updated", resourceType: "site-appearance" },
  about: { action: "settings.about_updated", resourceType: "site-settings" },
};

/** 發布草稿；只有管理者可以。 */
export async function POST(request: Request, context: Context) {
  const { page } = await context.params;
  if (!isDraftPage(page)) return privateNoStore(jsonError("不支援的頁面", 404));
  const denied = await requireAdminMutation(request, PAGE_PUBLISH_PERMISSION);
  if (denied) return denied;

  try {
    const payload = await readJsonObject(request);
    const { actorId } = await revisionContext();
    const { changedFields, publicRevision } = await pageDraftUseCases.publish(page, payload, actorId);
    const { action, resourceType } = PAGES[page];
    revalidatePublicContent(action);
    await recordAuditEventSafely({ action, resourceType, resourceId: "default", summary: { changedFields } });
    return privateNoStore(jsonOk({ publicRevision }));
  } catch (error) {
    // 確認時須帶回這個版本號
    if (error instanceof PublicContentChanged) {
      return privateNoStore(jsonError(error.message, error.status, { "X-Public-Revision": String(error.publicRevision) }));
    }
    return privateNoStore(handleApiError(error));
  }
}
