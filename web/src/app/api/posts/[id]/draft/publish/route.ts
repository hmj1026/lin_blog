import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { recordPostChanges } from "@/lib/server/post-audit";
import { publicContentChangedErrors } from "@/lib/server/public-content-changed";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { readJsonObject } from "@/lib/server/read-json";
import { revisionContext } from "@/lib/server/revision-context";
import { postDraftUseCases } from "@/modules/posts";

type Context = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

/** 發布未發布的變更；活動紀錄只留欄位名稱。 */
export async function POST(request: Request, context: Context) {
  return guardedRoute(request, "posts:write", "admin.posts.draft.publish_failed", async () => {
    const { id } = await context.params;
    const payload = await readJsonObject(request);
    const { actorId } = await revisionContext();
    const { publicRevision, publishedAt, scope, changedFields, skippedCategories, skippedTags, changes } =
      await postDraftUseCases.publish(id, payload, actorId);
    revalidatePublicContent("post.changes_published");
    await recordAuditEventSafely({ action: "post.changes_published", resourceType: "post", resourceId: id, summary: { scope, changedFields } });
    await recordPostChanges(id, changes);
    return jsonOk({ publicRevision, publishedAt, skippedCategories, skippedTags });
  }, publicContentChangedErrors);
}
