import { jsonOk } from "@/lib/api-utils";
import { guardedRoute, INQUIRY_PERMISSION } from "@/lib/server/inquiry-admin";
import { inquiryHandling, toInquiryFilter } from "@/modules/inquiries";

export const dynamic = "force-dynamic";

/** GET /api/admin/inquiries — 清單只含遮蔽後的 Email。 */
export async function GET(request: Request) {
  return guardedRoute(request, [INQUIRY_PERMISSION], "admin.inquiries.list_failed", async () => {
    const params = new URL(request.url).searchParams;
    return jsonOk(await inquiryHandling.list({
      ...toInquiryFilter({ status: params.get("status"), typeId: params.get("type") }),
      deleted: params.get("deleted") === "1",
      page: Number(params.get("page") ?? 1),
    }));
  });
}
