import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { sitePagesQueries } from "@/lib/server-queries";

/** 目前公開的合作邀約；修改一律經 `/api/page-drafts/collaboration` 的草稿與發布。 */
export async function GET(request: Request) {
  return guardedRoute(request, "settings:manage", "admin.site_pages.collaboration.list_failed", async () => {
    return jsonOk(await sitePagesQueries.getCollaboration());
  });
}
