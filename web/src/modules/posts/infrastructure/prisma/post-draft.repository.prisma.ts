import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { notFoundError } from "@/lib/errors";
import { lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { publicPostWhere } from "@/lib/prisma/public-post-visibility";
import { invalidateSlugRedirects } from "@/lib/slug-redirect-cache";
import type { PostDraftRecord, PostDraftRepository } from "../../application/ports";
import { countUnreadableMetrics, parseStoredMetrics } from "../../domain/case-study";
import { readAdminPost, slugConflict, writePostWithVersion } from "./post.repository.prisma";
import { followMerges, lockPosts } from "./taxonomy-merge";

type Tx = Prisma.TransactionClient;

async function read(client: Tx, where: Prisma.PostDraftWhereInput): Promise<PostDraftRecord | null> {
  const row = await client.postDraft.findFirst({ where, omit: { postId: true, createdAt: true } });
  if (!row) return null;
  const { revision, basePublicUpdatedAt, editorId, updatedAt, metrics, ...content } = row;
  const editor = editorId
    // 含已刪除：最後編輯者的名稱即使帳號停用仍須顯示
    ? await client.user.findUnique({ where: { id: editorId }, select: { name: true, email: true } })
    : null;
  // 依序查詢：交易內共用同一條連線
  const categories = await followMerges(client, "category", content.categoryIds);
  const tags = await followMerges(client, "tag", content.tagIds);
  return {
    content: { ...content, categoryIds: categories.ids, tagIds: tags.ids, metrics: countUnreadableMetrics(metrics) ? undefined : parseStoredMetrics(metrics) },
    revision,
    basePublicUpdatedAt,
    editorName: editor?.name || editor?.email || null,
    updatedAt,
  };
}

/** 公開版本的原始指標，含無法讀取的項目。 */
async function rawMetrics(tx: Tx, postId: string) {
  // 含已刪除：呼叫端已鎖住並確認文章未刪除
  const { metrics } = await tx.post.findUniqueOrThrow({ where: { id: postId }, select: { metrics: true } });
  return metrics ?? [];
}

export const postDraftRepositoryPrisma: PostDraftRepository = {
  get: (postId) => read(prisma, { postId, post: publicPostWhere(new Date(), "ALL") }),

  async locked(postId, work) {
    let publishedSlug: string | undefined;
    try {
      const result = await prisma.$transaction(async (tx) => {
        // 取鎖順序與直接更新文章相同：媒體引用 → 文章。共享鎖讓刪圖方看得到變更新增的引用
        await lockMediaReferencesShared(tx);
        await lockPosts(tx, [postId]);
        const post = await readAdminPost(tx, postId);
        if (!post) throw notFoundError("文章不存在");
        return work({
          post,
          get: () => read(tx, { postId }),

          async put({ content: { metrics, ...content }, ...state }) {
            const data = { ...content, ...state };
            await tx.postDraft.upsert({
              where: { postId },
              create: { ...data, postId, metrics: metrics ?? await rawMetrics(tx, postId) },
              update: { ...data, metrics },
            });
            await tx.$executeRaw`UPDATE "PostDraft" SET "revision" = nextval(pg_get_serial_sequence('"PostDraft"', 'revision')) WHERE "postId" = ${postId}`;
            return (await read(tx, { postId }))!;
          },

          async delete() {
            await tx.postDraft.delete({ where: { postId } });
          },

          async taxonomy({ categoryIds, tagIds }) {
            return { categories: await followMerges(tx, "category", categoryIds), tags: await followMerges(tx, "tag", tagIds) };
          },

          publish({ version, update }) {
            publishedSlug = update.slug;
            return writePostWithVersion(tx, { id: postId, expectedUpdatedAt: post.updatedAt, version, update });
          },
        });
      });
      if (publishedSlug !== undefined) invalidateSlugRedirects();
      return result;
    } catch (error) {
      if (publishedSlug === undefined) throw error;
      throw await slugConflict(error, publishedSlug, postId);
    }
  },
};
