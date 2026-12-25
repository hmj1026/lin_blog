import type { CategoryPurpose, PostType } from "../../domain";
import { PostStatus, type Prisma } from "@prisma/client";
import type { PostRepository } from "../../application/ports";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { publicPostWhere } from "@/lib/prisma/public-post-visibility";
import { assertReferencedMediaUsable, lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { loadPage } from "@/lib/pagination-utils";
import { mapPostTypeFromPrisma, mapPostTypeToPrisma, mapPostStatusFromPrisma, mapPostStatusToPrisma } from "./mappers";
import { changingSlugs, claimSlug, recordSlugChange } from "./slug-history";
import { lockPosts } from "./taxonomy-merge";

// updateWithVersion 內用來觸發 transaction rollback 並回報結果的哨兵錯誤。
class VersionConflictError extends Error {}
class PostNotFoundError extends Error {}

/** 文章更新的純量欄位映射（不含 categories/tags 關聯——updateMany 不支援 nested relation 寫入）。 */
function toScalarUpdateData(data: {
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  coverImage?: string | null;
  coverImageAlt?: string | null;
  readingTime?: string | null;
  featured?: boolean;
  allowRawHtml?: boolean;
  showRawHtmlToc?: boolean;
  type?: PostType;
  status: PostStatus;
  publishedAt?: Date | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  ogImage?: string | null;
  authorId?: string | null;
}) {
  return {
    slug: data.slug,
    title: data.title,
    excerpt: data.excerpt,
    content: data.content,
    coverImage: data.coverImage,
    coverImageAlt: data.coverImageAlt,
    readingTime: data.readingTime,
    featured: data.featured ?? false,
    allowRawHtml: data.allowRawHtml ?? false,
    showRawHtmlToc: data.showRawHtmlToc ?? false,
    type: data.type && mapPostTypeToPrisma(data.type),
    status: mapPostStatusToPrisma(data.status),
    publishedAt: data.publishedAt,
    seoTitle: data.seoTitle ?? null,
    seoDescription: data.seoDescription ?? null,
    ogImage: data.ogImage ?? null,
    authorId: data.authorId ?? undefined,
  };
}

/**
 * 公開文章列表查詢的最大筆數上限，避免呼叫端未指定或誤傳過大 take 造成無界查詢。
 */
const MAX_LIST_TAKE = 100;

/** 文章只帶使用中的分類與標籤；所有讀取都用這一份。 */
const activeTaxonomy = {
  categories: {
    where: { deletedAt: null },
    select: { id: true, slug: true, name: true, description: true, showInNav: true, navOrder: true, purpose: true },
  },
  tags: {
    where: { deletedAt: null },
    select: { id: true, slug: true, name: true },
  },
} as const;

/**
 * 覆寫文章的分類與標籤，並保留已刪除的項目。
 * 編輯畫面看不到已刪除的項目；若一併移除，復原分類後就找不回原本的文章。
 */
async function replaceTaxonomy(
  tx: Prisma.TransactionClient,
  postId: string,
  { categoryIds, tagIds }: { categoryIds?: string[] | null; tagIds?: string[] | null }
) {
  if (!categoryIds && !tagIds) return;
  const deleted = { where: { deletedAt: { not: null } }, select: { id: true } };
  const hidden = await tx.post.findUniqueOrThrow({ where: { id: postId }, select: { categories: deleted, tags: deleted } });
  await tx.post.update({
    where: { id: postId },
    data: {
      categories: categoryIds ? { set: [...categoryIds.map((id) => ({ id })), ...hidden.categories] } : undefined,
      tags: tagIds ? { set: [...tagIds.map((id) => ({ id })), ...hidden.tags] } : undefined,
    },
    select: { id: true },
  });
}

const postListItemSelect = {
  id: true,
  slug: true,
  title: true,
  excerpt: true,
  coverImage: true,
  coverImageAlt: true,
  readingTime: true,
  featured: true,
  allowRawHtml: true,
  showRawHtmlToc: true,
  type: true,
  status: true,
  publishedAt: true,
  seoTitle: true,
  seoDescription: true,
  ogImage: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  author: {
    select: {
      id: true,
      name: true,
      email: true,
      deletedAt: true,
    },
  },
  ...activeTaxonomy,
} as const;

function mapPostRecord<T extends Prisma.PostGetPayload<{ select: typeof postListItemSelect }>>(post: T) {
  return {
    ...post,
    type: mapPostTypeFromPrisma(post.type),
    status: mapPostStatusFromPrisma(post.status),
  };
}

/** 生活文章是屬於任一生活分類的文章；專業是其餘全部，含未分類。 */
export function purposeWhere(purpose?: CategoryPurpose): Prisma.PostWhereInput {
  const life = { some: { purpose: "LIFE" as const, deletedAt: null } };
  if (purpose === "LIFE") return { categories: life };
  if (purpose === "PROFESSIONAL") return { NOT: { categories: life } };
  return {};
}

export const postRepositoryPrisma: PostRepository = {
  async listPublished(params) {
    const posts = await prisma.post.findMany({
      where: {
        id: params?.ids || params?.excludeIds ? { in: params.ids, notIn: params.excludeIds } : undefined,
        AND: [
          params?.categoryIds?.length ? { categories: { some: { id: { in: params.categoryIds }, deletedAt: null } } } : {},
          purposeWhere(params?.purpose),
        ],
        featured: params?.featured ?? undefined,
        ...publicPostWhere(new Date()),
        categories: params?.categorySlug ? { some: { slug: params.categorySlug } } : undefined,
        tags: params?.tag
          ? {
              some: {
                OR: [{ name: params.tag }, { slug: params.tag }],
              },
            }
          : undefined,
      },
      select: postListItemSelect,
      // 發布時間相同時以識別碼排序，每次順序一致
      orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { id: "desc" }],
      take: Math.max(1, Math.min(params?.take ?? MAX_LIST_TAKE, MAX_LIST_TAKE)),
    });
    return posts.map(mapPostRecord);
  },

  async listPublishedPaginated(params) {
    const { pageSize, categorySlug, tag } = params;

    const where = {
      ...publicPostWhere(new Date(), params.type),
      AND: [purposeWhere(params.purpose)],
      categories: categorySlug ? { some: { slug: categorySlug } } : undefined,
      tags: tag
        ? {
            some: {
              OR: [{ name: tag }, { slug: tag }],
            },
          }
        : undefined,
    };

    const { posts, ...pagination } = await loadPage({ page: params.page, pageSize }, async (page) => {
      const [posts, total] = await Promise.all([
        prisma.post.findMany({
          where,
          select: postListItemSelect,
          orderBy: { publishedAt: { sort: "desc", nulls: "last" } },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.post.count({ where }),
      ]);
      return { posts, total };
    });

    return { data: posts.map(mapPostRecord), pagination };
  },

  async listForAdmin(params) {
    const pageSize = Math.max(1, Math.min(params.pageSize, 100));
    const query = params.query?.trim();
    const where = {
      deletedAt: params.deleted ? { not: null } : null,
      status: params.status ? mapPostStatusToPrisma(params.status) : undefined,
      type: params.type,
      featured: params.featured,
      categories: params.categoryId ? { some: { id: params.categoryId } } : undefined,
      tags: params.tagId ? { some: { id: params.tagId } } : undefined,
      OR: query ? [
        { title: { contains: query, mode: "insensitive" as const } },
        { slug: { contains: query, mode: "insensitive" as const } },
      ] : undefined,
    };
    const primaryOrderBy = params.sort === "title-asc"
      ? { title: "asc" as const }
      : params.sort === "created-desc"
        ? { createdAt: "desc" as const }
        : params.sort === "published-desc"
          ? { publishedAt: { sort: "desc" as const, nulls: "last" as const } }
          : { updatedAt: "desc" as const };
    const orderBy = [primaryOrderBy, { id: "desc" as const }];
    const { posts, ...pagination } = await loadPage({ page: params.page, pageSize }, async (page) => {
      const [posts, total] = await Promise.all([
        prisma.post.findMany({
          where,
          orderBy,
          select: postListItemSelect,
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.post.count({ where }),
      ]);
      return { posts, total };
    });
    return { data: posts.map(mapPostRecord), pagination };
  },
  async countActive() {
    return prisma.post.count({ where: { deletedAt: null } });
  },
  async listPublishedForSitemap() {
    return prisma.post.findMany({
      where: publicPostWhere(new Date(), "ALL"),
      select: { type: true, slug: true, updatedAt: true, publishedAt: true },
      orderBy: { publishedAt: { sort: "desc", nulls: "last" } },
    });
  },
  async getBySlug(slug) {
    const post = await prisma.post.findUnique({
      where: { slug },
      include: {
        ...activeTaxonomy,
        author: true,
      },
    });
    if (!post || post.deletedAt) return null;
    return mapPostRecord(post);
  },
  /** 已選文章可能已移至回收桶，僅讀取辨識與判斷可見性所需的欄位。 */
  async listFeaturedPostMetadata(ids) {
    return prisma.post.findMany({
      where: { id: { in: ids } },
      select: { id: true, title: true, type: true, status: true, publishedAt: true, deletedAt: true },
    });
  },
  async getById(id) {
    const post = await prisma.post.findUnique({
      where: { id },
      include: {
        ...activeTaxonomy,
        author: true,
      },
    });
    if (!post || post.deletedAt) return null;
    return mapPostRecord(post);
  },
  async listRelated(params) {
    const categoryIds = params.categoryIds.filter(Boolean);
    const tagIds = params.tagIds.filter(Boolean);
    const relatedOr = [
      ...(categoryIds.length ? [{ categories: { some: { id: { in: categoryIds } } } }] : []),
      ...(tagIds.length ? [{ tags: { some: { id: { in: tagIds } } } }] : []),
    ];
    const posts = await prisma.post.findMany({
      where: {
        slug: { not: params.excludeSlug },
        AND: [
          publicPostWhere(new Date()),
          ...(relatedOr.length ? [{ OR: relatedOr }] : []),
        ],
      },
      select: postListItemSelect,
      orderBy: { publishedAt: { sort: "desc", nulls: "last" } },
      take: params.take,
    });
    return posts.map(mapPostRecord);
  },
  async create(data) {
    // 與媒體刪除方共享 advisory lock 互斥，避免在確認媒體無引用後、刪除前寫入新的引用。
    return changingSlugs(async (tx) => {
      await lockMediaReferencesShared(tx);
      // 取鎖後重驗：引用的媒體若已被（先行提交的）刪除交易軟刪除，須拒絕寫入。
      await assertReferencedMediaUsable(tx, [data.coverImage, data.ogImage, data.content]);
      const created = await tx.post.create({
        data: {
          slug: data.slug,
          title: data.title,
          excerpt: data.excerpt,
          content: data.content,
          coverImage: data.coverImage,
          coverImageAlt: data.coverImageAlt,
          readingTime: data.readingTime,
          featured: data.featured ?? false,
          allowRawHtml: data.allowRawHtml ?? false,
          showRawHtmlToc: data.showRawHtmlToc ?? false,
          type: data.type && mapPostTypeToPrisma(data.type),
          status: mapPostStatusToPrisma(data.status),
          publishedAt: data.publishedAt,
          seoTitle: data.seoTitle ?? null,
          seoDescription: data.seoDescription ?? null,
          ogImage: data.ogImage ?? null,
          authorId: data.authorId ?? undefined,
          categories: { connect: data.categoryIds?.map((id) => ({ id })) ?? [] },
          tags: { connect: data.tagIds?.map((id) => ({ id })) ?? [] },
        },
        select: { id: true },
      });
      // 寫入後才清除：同時改名的交易提交前，唯一索引讓新建在此等候，之後看得到它留下的舊紀錄
      await claimSlug(tx, "POST", data.slug);
      return created;
    });
  },
  async update(id, data) {
    // 與媒體刪除方共享 advisory lock 互斥，避免在確認媒體無引用後、刪除前寫入新的引用。
    return changingSlugs(async (tx) => {
      await lockMediaReferencesShared(tx);
      // 取鎖後重驗：引用的媒體若已被（先行提交的）刪除交易軟刪除，須拒絕寫入。
      await assertReferencedMediaUsable(tx, [data.coverImage, data.ogImage, data.content]);
      // 先鎖住文章：避免同時改名時漏記舊代稱；寫入關聯後才加鎖會互相死結
      await lockPosts(tx, [id]);
      await replaceTaxonomy(tx, id, data);
      const before = await tx.post.findUnique({ where: { id }, select: { slug: true } });
      const updated = await tx.post.update({ where: { id }, data: toScalarUpdateData(data), select: { id: true } });
      await recordSlugChange(tx, "POST", id, before?.slug, data.slug);
      return updated;
    });
  },
  async updateWithVersion({ id, expectedUpdatedAt, version, update }) {
    try {
      let nextUpdatedAt: Date | null = null;
      await changingSlugs(async (tx) => {
        // 與媒體刪除方共享 advisory lock 互斥，避免在確認媒體無引用後、刪除前寫入新的引用。
        await lockMediaReferencesShared(tx);
        // 取鎖後重驗：引用的媒體若已被（先行提交的）刪除交易軟刪除，須拒絕寫入。
        await assertReferencedMediaUsable(tx, [update.coverImage, update.ogImage, update.content]);
        const existing = await tx.post.findFirst({ where: { id, deletedAt: null }, select: { id: true, slug: true } });
        if (!existing) throw new PostNotFoundError();

        // 1) 先在同一 transaction 內快照當前版本
        await tx.postVersion.create({
          data: {
            postId: id,
            title: version.title,
            excerpt: version.excerpt,
            content: version.content,
            allowRawHtml: version.allowRawHtml ?? false,
            showRawHtmlToc: version.showRawHtmlToc ?? false,
            snapshot: version.snapshot,
            editorId: version.editorId ?? null,
          },
        });

        // 2) 樂觀鎖更新純量欄位：僅當 updatedAt 未變更時才寫入；count === 0 表示他人已更新
        const result = await tx.post.updateMany({
          where: { id, updatedAt: expectedUpdatedAt, deletedAt: null },
          data: toScalarUpdateData(update),
        });
        if (result.count === 0) throw new VersionConflictError();

        // 3) 關聯欄位（updateMany 不支援），在樂觀鎖確認後於同一 transaction 內寫入
        await replaceTaxonomy(tx, id, update);
        await recordSlugChange(tx, "POST", id, existing.slug, update.slug);

        const row = await tx.post.findUnique({ where: { id }, select: { updatedAt: true } });
        nextUpdatedAt = row?.updatedAt ?? null;
      });
      return { ok: true as const, id, updatedAt: nextUpdatedAt ?? new Date() };
    } catch (error) {
      if (error instanceof VersionConflictError) return { ok: false as const, reason: "conflict" as const };
      if (error instanceof PostNotFoundError) return { ok: false as const, reason: "not-found" as const };
      throw error;
    }
  },
  async softDelete(id) {
    return prisma.post.update({ where: { id }, data: { deletedAt: new Date() }, select: { id: true } });
  },
  async restore(id) {
    return prisma.post.update({ where: { id }, data: { deletedAt: null }, select: { id: true } });
  },

  async batchAction(params) {
    // 逐筆隔離：單筆資料庫更新失敗只讓該筆回報 failed，不使整批 reject，
    // 讓管理員能明確得知哪些成功、哪些失敗，而非整體 500 且已提交部分更新卻無從得知。
    const results = await Promise.all(params.postIds.map(async (id) => {
      try {
        const result = params.action === "publish"
          ? await prisma.post.updateMany({ where: { id, deletedAt: null, status: PostStatus.DRAFT }, data: { status: PostStatus.PUBLISHED } })
          : params.action === "draft"
            ? await prisma.post.updateMany({ where: { id, deletedAt: null, status: PostStatus.PUBLISHED }, data: { status: PostStatus.DRAFT } })
            : await prisma.post.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } });
        return result.count > 0
          ? { id, ok: true as const }
          : { id, ok: false as const, error: "not-applicable" as const };
      } catch (error) {
        logger.error("posts.batch_action_failed", {
          postId: id,
          action: params.action,
          message: error instanceof Error ? error.message : String(error),
        });
        return { id, ok: false as const, error: "failed" as const };
      }
    }));
    return { count: results.filter((result) => result.ok).length, results };
  },

  async publishDueScheduled(now) {
    const scheduledPosts = await prisma.post.findMany({
      where: { status: PostStatus.SCHEDULED, publishedAt: { lte: now }, deletedAt: null },
      select: { id: true, slug: true, publishedAt: true },
    });
    if (scheduledPosts.length === 0) return { count: 0, published: [] };

    const ids = scheduledPosts.map((post) => post.id);
    // 單一原子 updateMany：WHERE 仍完整帶入資格條件，若編輯者在 findMany 後取消排程、
    // 延後 publishedAt 或刪除文章，該筆不會被此次 UPDATE 命中；相較逐筆迴圈，
    // 常數次資料庫往返不隨到期文章數量線性增長。
    const updateResult = await prisma.post.updateMany({
      where: { id: { in: ids }, status: PostStatus.SCHEDULED, publishedAt: { lte: now }, deletedAt: null },
      data: { status: PostStatus.PUBLISHED },
    });
    if (updateResult.count === 0) return { count: 0, published: [] };

    const publishedRows = await prisma.post.findMany({
      where: { id: { in: ids }, status: PostStatus.PUBLISHED },
      select: { id: true },
    });
    const publishedIds = new Set(publishedRows.map((row) => row.id));
    const published = scheduledPosts.filter((post) => publishedIds.has(post.id));
    return { count: published.length, published };
  },

  async listForExport(params) {
    const ids = params.ids?.filter(Boolean);
    const posts = await prisma.post.findMany({
      where: { deletedAt: null, ...(ids?.length ? { id: { in: ids } } : {}) },
      include: activeTaxonomy,
      orderBy: { createdAt: "desc" },
    });

    return posts.map((p) => ({
      slug: p.slug,
      title: p.title,
      excerpt: p.excerpt,
      content: p.content,
      coverImage: p.coverImage,
      coverImageAlt: p.coverImageAlt,
      readingTime: p.readingTime,
      featured: p.featured,
      allowRawHtml: p.allowRawHtml,
      showRawHtmlToc: p.showRawHtmlToc,
      type: mapPostTypeFromPrisma(p.type),
      status: mapPostStatusFromPrisma(p.status),
      publishedAt: p.publishedAt,
      seoTitle: p.seoTitle,
      seoDescription: p.seoDescription,
      ogImage: p.ogImage,
      categories: p.categories,
      tags: p.tags,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    }));
  },
};
