import { handleApiError, jsonError, jsonOk } from "@/lib/api-utils";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { privateNoStore } from "@/lib/server/private-no-store";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { readJsonObject } from "@/lib/server/read-json";
import { revisionContext } from "@/lib/server/revision-context";
import { siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { PAGE_PUBLISH_PERMISSION, isDraftPage, pageDraftUseCases, type DraftPage } from "@/modules/page-drafts";
import { changedFields, toSnapshot } from "@/modules/revisions";

type Context = { params: Promise<{ page: string }> };

export const dynamic = "force-dynamic";

/** 稽核沿用各頁直接更新時的名稱；published 用來列出這次改變的欄位。 */
const PAGES: Record<DraftPage, { action: string; resourceType: string; published: () => Promise<object | null> }> = {
  homepage: { action: "appearance.homepage_updated", resourceType: "site-appearance", published: () => siteAppearanceQueries.getHomepage() },
  about: { action: "settings.about_updated", resourceType: "site-settings", published: () => siteSettingsQueries.getDefault() },
};

/** 發布草稿；只有管理者可以。 */
export async function POST(request: Request, context: Context) {
  const { page } = await context.params;
  if (!isDraftPage(page)) return privateNoStore(jsonError("不支援的頁面", 404));
  const denied = await requireAdminMutation(request, PAGE_PUBLISH_PERMISSION);
  if (denied) return denied;

  try {
    const payload = await readJsonObject(request);
    const { action, resourceType, published } = PAGES[page];
    const before = await published();
    const { actorId } = await revisionContext();
    const { content, publicRevision } = await pageDraftUseCases.publish(page, payload, actorId);
    revalidatePublicContent(action);
    await recordAuditEventSafely({
      action, resourceType, resourceId: "default",
      summary: { changedFields: changedFields(page, toSnapshot(page, before ?? {}), toSnapshot(page, content)) },
    });
    return privateNoStore(jsonOk({ publicRevision }));
  } catch (error) {
    return privateNoStore(handleApiError(error));
  }
}
