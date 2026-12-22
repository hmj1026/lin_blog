import { jsonError } from "@/lib/api-utils";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { startPreview } from "@/lib/server/draft-preview";
import { isSiteLayout } from "@/modules/site-appearance/client";

// 公開快取不受影響：只替目前的瀏覽器設定預覽 cookie
/** POST /api/preview/layout：以表單開始版型預覽，再回到首頁。 */
export async function POST(request: Request) {
  const denied = await requireAdminMutation(request, "settings:manage");
  if (denied) return denied;

  const layout = (await request.formData()).get("layout");
  if (!isSiteLayout(layout)) return jsonError("請選擇內建的版型", 400);

  await startPreview("layout", layout);
  // 303 讓瀏覽器改用 GET；redirect() 會回 307，把 POST 重送到首頁
  return new Response(null, { status: 303, headers: { Location: "/" } });
}
