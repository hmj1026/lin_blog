import { isReadablePost, postDraftUseCases, postsUseCases } from "@/modules/posts";

type Payload = Parameters<typeof postsUseCases.updatePostWithVersion>[1];

/** 依文章目前是否公開還原版本：公開中先還原到未發布的變更再發布。 */
export async function restoreVersion(id: string, versionId: string) {
  const restored = await postsUseCases.restorePostVersion(id, versionId);
  if (restored.ok || restored.error !== "public") return restored;
  const report = await postDraftUseCases.restoreVersion(id, versionId, { draftRevision: 0 }, null);
  await postDraftUseCases.publish(id, { revision: (await postDraftUseCases.get(id))!.revision }, null);
  return { ok: true as const, ...report };
}

/** 依文章目前是否公開，走編輯頁相同的路徑：公開中先存成未發布的變更再發布，其他直接儲存。 */
export async function editPost(id: string, payload: Payload) {
  const post = await postsUseCases.getPostById(id);
  if (!post || !isReadablePost(post, { allowDraft: false })) return postsUseCases.updatePostWithVersion(id, payload);
  if (payload.status && payload.status !== "PUBLISHED") throw new Error("公開中的文章改狀態請用批次操作");
  const draft = await postDraftUseCases.get(id);
  const content = { ...payload, publishedAt: payload.publishedAt?.toISOString() };
  const { revision } = await postDraftUseCases.save(id, { content, revision: draft?.revision ?? 0, publicRevision: post.updatedAt.getTime() }, null);
  const { publicRevision } = await postDraftUseCases.publish(id, { revision }, null);
  return { ok: true as const, id, updatedAt: new Date(publicRevision) };
}
