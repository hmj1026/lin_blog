import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { PAGE_DRAFT_PERMISSIONS } from "@/modules/page-drafts";

export const dynamic = "force-dynamic";

// 公開快取不受影響：只產生識別碼，不寫入任何資料

/** 新增服務時取得固定的識別碼；由伺服器產生，才不會因名稱或裝置而重複。 */
export async function POST(request: Request) {
  return guardedRoute(request, { any: PAGE_DRAFT_PERMISSIONS }, "admin.service_ids.create_failed", async () =>
    jsonOk({ id: crypto.randomUUID() }));
}
