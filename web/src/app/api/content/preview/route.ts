import { guardedRoute } from "@/lib/server/guarded-route";
import { z } from "zod";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { prepareForRender, sanitizeContentByMode } from "@/lib/content-pipeline";
import { readJsonObject } from "@/lib/server/read-json";

const previewSchema = z.object({
  html: z.string().max(1_000_000).regex(/\S/),
});

// 公開快取不受影響：只轉換傳入的內容，不寫入資料。
export async function POST(request: Request) {
  return guardedRoute(request, { any: ["posts:write", "settings:manage", "pages:draft"] }, "admin.content.preview_failed", async () => {
    const parsed = previewSchema.safeParse(await readJsonObject(request));
    if (!parsed.success) {
      if (parsed.error.issues[0]?.code === "too_big") return jsonError("預覽內容過長", 413);
      return jsonError("請輸入 HTML 內容");
    }

    const sanitized = sanitizeContentByMode(parsed.data.html, true);
    const { html, tocItems } = prepareForRender(sanitized, true);
    return jsonOk({ html, tocItems });
  });
}
