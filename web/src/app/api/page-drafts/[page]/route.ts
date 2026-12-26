import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonError, jsonOk } from "@/lib/api-utils";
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
export async function GET(request: Request, context: Context) {
  const { page } = await context.params;
  if (!isDraftPage(page)) return unknownPage();
  return guardedRoute(request, { any: PAGE_DRAFT_PERMISSIONS }, "admin.page_drafts.detail_failed", async () => {
    const draft = await pageDraftUseCases.get(page);
    return jsonOk(draft && toMeta(draft));
  });
}

/** 儲存草稿；修訂號不符時拒絕。 */
export async function PUT(request: Request, context: Context) {
  const { page } = await context.params;
  if (!isDraftPage(page)) return unknownPage();
  return guardedRoute(request, { any: PAGE_DRAFT_PERMISSIONS }, "admin.page_drafts.update_failed", async () => {
    const payload = await readJsonObject(request);
    const { actorId } = await revisionContext();
    return jsonOk(toMeta(await pageDraftUseCases.save(page, payload, actorId)));
  });
}

/** 捨棄草稿，無法復原。 */
export async function DELETE(request: Request, context: Context) {
  const { page } = await context.params;
  if (!isDraftPage(page)) return unknownPage();
  return guardedRoute(request, { any: PAGE_DRAFT_PERMISSIONS }, "admin.page_drafts.delete_failed", async () => {
    await pageDraftUseCases.discard(page, await readJsonObject(request));
    return jsonOk(null);
  });
}
