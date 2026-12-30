import { jsonError, jsonOk } from "@/lib/api-utils";
import { readJsonObject } from "@/lib/server/read-json";
import { guardedRoute } from "@/lib/server/guarded-route";
import { postsUseCases } from "@/modules/posts";

// 公開快取不受影響：僅查詢代稱，不寫入資料。
export async function POST(request: Request) {
  return guardedRoute(request, "posts:write", "admin.posts.slug_suggestion_failed", async () => {
    const { title } = await readJsonObject(request);
    if (typeof title !== "string" || !title.trim()) return jsonError("請輸入標題");
    return jsonOk({ slug: await postsUseCases.suggestSlug(title) });
  });
}
