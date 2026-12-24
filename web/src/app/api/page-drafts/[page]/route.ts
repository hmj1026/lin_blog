import { handleApiError, jsonError, jsonOk, requireAnyPermission } from "@/lib/api-utils";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { privateNoStore } from "@/lib/server/private-no-store";
import { readJsonObject } from "@/lib/server/read-json";
import { revisionContext } from "@/lib/server/revision-context";
import { PAGE_DRAFT_PERMISSIONS, isDraftPage, pageDraftUseCases, type DraftRecord } from "@/modules/page-drafts";

type Context = { params: Promise<{ page: string }> };

export const dynamic = "force-dynamic";

// 公開快取不受影響：這裡只寫入草稿，公開內容僅由 publish 寫入

/** 回應只帶草稿的狀態，不回傳內容。 */
const toMeta = ({ revision, editorName, updatedAt }: DraftRecord) => ({ revision, editorName, updatedAt });
const unknownPage = () => privateNoStore(jsonError("不支援的頁面", 404));

/** 目前草稿的修訂號與最後編輯者。 */
export async function GET(_request: Request, context: Context) {
  const { page } = await context.params;
  if (!isDraftPage(page)) return unknownPage();
  const denied = await requireAnyPermission(PAGE_DRAFT_PERMISSIONS);
  if (denied) return privateNoStore(denied);

  try {
    const draft = await pageDraftUseCases.get(page);
    return privateNoStore(jsonOk(draft && toMeta(draft)));
  } catch (error) {
    return privateNoStore(handleApiError(error));
  }
}

/** 儲存草稿；修訂號不符時拒絕。 */
export async function PUT(request: Request, context: Context) {
  const { page } = await context.params;
  if (!isDraftPage(page)) return unknownPage();
  const denied = await requireAdminMutation(request, PAGE_DRAFT_PERMISSIONS);
  if (denied) return denied;

  try {
    const payload = await readJsonObject(request);
    const { actorId } = await revisionContext();
    return privateNoStore(jsonOk(toMeta(await pageDraftUseCases.save(page, payload, actorId))));
  } catch (error) {
    return privateNoStore(handleApiError(error));
  }
}

/** 捨棄草稿，無法復原。 */
export async function DELETE(request: Request, context: Context) {
  const { page } = await context.params;
  if (!isDraftPage(page)) return unknownPage();
  const denied = await requireAdminMutation(request, PAGE_DRAFT_PERMISSIONS);
  if (denied) return denied;

  try {
    await pageDraftUseCases.discard(page, await readJsonObject(request));
    return privateNoStore(jsonOk(null));
  } catch (error) {
    return privateNoStore(handleApiError(error));
  }
}
