import { z } from "zod";
import { handleApiError, jsonError, jsonOk } from "@/lib/api-utils";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { prepareForRender, sanitizeContentByMode } from "@/lib/content-pipeline";
import { readJsonObject } from "@/lib/server/read-json";

const previewSchema = z.object({
  html: z.string().max(1_000_000).regex(/\S/),
});

// 公開快取不受影響：只轉換傳入的內容，不寫入資料。
export async function POST(request: Request) {
  try {
    const denied = await requireAdminMutation(request, ["posts:write", "settings:manage", "pages:draft"]);
    if (denied) return denied;

    const parsed = previewSchema.safeParse(await readJsonObject(request));
    if (!parsed.success) {
      if (parsed.error.issues[0]?.code === "too_big") return jsonError("預覽內容過長", 413);
      return jsonError("請輸入 HTML 內容");
    }

    const sanitized = sanitizeContentByMode(parsed.data.html, true);
    const { html, tocItems } = prepareForRender(sanitized, true);
    return jsonOk({ html, tocItems }, { headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return handleApiError(error);
  }
}
