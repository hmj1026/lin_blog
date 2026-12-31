import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { recordPostChanges } from "@/lib/server/post-audit";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { revisionContext } from "@/lib/server/revision-context";
import { postDraftUseCases } from "@/modules/posts";

type Context = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

/** 單篇改回草稿，未發布的變更併入文章；已不是公開狀態時視為完成。 */
export async function POST(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.posts.withdraw_failed", async () => {
    const { id } = await context.params;
    const { actorId } = await revisionContext();
    const changes = await postDraftUseCases.withdrawOne(id, actorId);
    if (changes) {
      revalidatePublicContent("post.unpublished");
      await recordPostChanges(id, changes);
    }
    return jsonOk(null);
  });
}
