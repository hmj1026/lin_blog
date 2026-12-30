import { jsonError, jsonOk } from "@/lib/api-utils";
import { guardedRoute } from "@/lib/server/guarded-route";
import { postsUseCases } from "@/modules/posts";

export async function GET(request: Request) {
  return guardedRoute(request, "posts:write", "admin.posts.slug_suggestion_failed", async () => {
    const title = new URL(request.url).searchParams.get("title");
    if (!title?.trim()) return jsonError("請輸入標題");
    if (Array.from(title).length > 300) return jsonError("標題最多 300 字");
    return jsonOk({ slug: await postsUseCases.suggestSlug(title) });
  });
}
