import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { notFoundError } from "@/lib/errors";
import { lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { publicPostWhere } from "@/lib/prisma/public-post-visibility";
import { invalidateSlugRedirects } from "@/lib/slug-redirect-cache";
import type { PostDraftRecord, PostDraftRepository } from "../../application/ports";
import { countUnreadableMetrics, parseStoredMetrics } from "../../domain/case-study";
import { mapPostRecord, postListItemSelect, readAdminPost, slugConflict, writePostWithVersion } from "./post.repository.prisma";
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

  async getPreview(slug) {
    const post = await prisma.post.findFirst({ where: { slug, deletedAt: null }, select: { ...postListItemSelect, content: true } });
    if (!post) return null;
    const draft = await postDraftRepositoryPrisma.get(post.id);
    if (!draft) return mapPostRecord(post);
    const { categoryIds, tagIds, metrics, ...content } = draft.content;
    const [categories, tags, industry] = await Promise.all([
      prisma.category.findMany({ where: { id: { in: categoryIds }, deletedAt: null }, select: postListItemSelect.categories.select }),
      prisma.tag.findMany({ where: { id: { in: tagIds }, deletedAt: null }, select: postListItemSelect.tags.select }),
      // 含已刪除：案例可沿用已刪除的產業，與公開內容相同
      content.industryId ? prisma.industry.findUnique({ where: { id: content.industryId }, select: postListItemSelect.industry.select }) : null,
    ]);
    // 網址維持公開代稱：變更中的代稱發布前打不開
    return mapPostRecord({ ...post, ...content, type: content.type, slug: post.slug, metrics: metrics ?? post.metrics, categories, tags, industry });
  },

  async listPending(postIds) {
    const rows = await prisma.postDraft.findMany({
      where: { postId: { in: postIds }, post: publicPostWhere(new Date(), "ALL") }, select: { postId: true },
    });
    return rows.map(({ postId }) => postId);
  },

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
