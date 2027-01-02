import { UNCATEGORIZED_CATEGORY, isReadablePost, keptPublishedAt, publishedAtOnSave, type CategoryPurpose, type PostType } from "../../domain";
import { PostStatus, Prisma } from "@prisma/client";
import type { AdminPostListParams, BatchResult, CaseWriteData, PostRepository, SavedPostTimes, VersionedPostUpdate } from "../../application/ports";
import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { publishProblems as checkPublication } from "../../domain/publish-check";
import { anonymousCaseWarning, countUnreadableMetrics, parseStoredMetrics, toPublicCaseInfo } from "../../domain/case-study";
import { ApiException, CASE_INDUSTRY_CODE, badRequest, conflict, notFoundError } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { publicPostWhere } from "@/lib/prisma/public-post-visibility";
import { assertReferencedMediaUsable, lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { loadPage } from "@/lib/pagination-utils";
import { mapPostTypeFromPrisma, mapPostTypeToPrisma, mapPostStatusFromPrisma, mapPostStatusToPrisma } from "./mappers";
import { readContentCovers } from "./content-covers";
import { changingSlugs, claimSlug, recordSlugChange } from "./slug-history";
import { followMerges, lockPosts } from "./taxonomy-merge";

/** 後台的狀態篩選，與 `displayedPostStatus` 相同：已發佈但時間未到算已排程。 */
function adminStatusWhere(status: NonNullable<AdminPostListParams["status"]>, now: Date) {
  if (status === "PUBLISHED") return { status, OR: [{ publishedAt: null }, { publishedAt: { lte: now } }] };
  if (status === "SCHEDULED") return { OR: [{ status }, { status: PostStatus.PUBLISHED, publishedAt: { gt: now } }] };
  return { status };
}

// writePostWithVersion 內用來觸發 transaction rollback 並回報結果的哨兵錯誤。
class VersionConflictError extends Error {}
class PostNotFoundError extends Error {}

/** 代稱重複時查出占用者，回傳告訴編輯者是哪一篇的錯誤；其他錯誤原樣回傳。須在交易回滾後呼叫。 */
export async function slugConflict(error: unknown, slug: string, id?: string): Promise<unknown> {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return error;
  // 含已刪除：垃圾桶中的文章仍占用代稱
  const occupant = await prisma.post.findUnique({ where: { slug }, select: { id: true, title: true, deletedAt: true } });
  // 沒有其他文章占用，代表衝突不在代稱
  if (!occupant || occupant.id === id) return error;
  return conflict(occupant.deletedAt
    ? `代稱已被使用：垃圾桶中的文章「${occupant.title}」占用此代稱，請到垃圾桶復原並改掉它的代稱，或改用其他代稱`
    : `代稱已被使用：文章「${occupant.title}」占用此代稱，請改用其他代稱`);
}

/** 寫入文章；代稱重複時指出占用的文章。 */
async function savingPost<T>(slug: string, write: (tx: Prisma.TransactionClient) => Promise<T>, id?: string): Promise<T> {
  try {
    return await changingSlugs(write);
  } catch (error) {
    throw await slugConflict(error, slug, id);
  }
}

/** 省略的案例欄位為 undefined，Prisma 不會變動它。 */
function caseColumns({ industryId, metrics, brandName, brandPublic, casePeriod, caseCoverImage, caseCoverImageAlt }: CaseWriteData) {
  return { industryId, metrics, brandName, brandPublic, casePeriod, caseCoverImage, caseCoverImageAlt };
}

/** 產業須存在且符合 `rule`；沿用文章目前的產業一律接受。 */
async function assertIndustry(tx: Prisma.TransactionClient, data: CaseWriteData, current: string | null) {
  const { industryId, industryRule = "selectable" } = data;
  if (!industryId || industryId === current) return;
  const industry = await tx.industry.findUnique({ where: { id: industryId }, select: { enabled: true, deletedAt: true } });
  if (!industry) throw badRequest("找不到指定的產業");
  const unavailable = industryRule !== "any" && (industry.deletedAt || (industryRule === "selectable" && !industry.enabled));
  if (unavailable) throw new ApiException("指定的產業已停用或刪除，請重新選擇", 400, CASE_INDUSTRY_CODE);
}

const publishCheckSelect = {
  id: true, slug: true, title: true, excerpt: true, content: true, allowRawHtml: true, type: true, industryId: true, metrics: true, casePeriod: true,
  publishedAt: true, updatedAt: true, publishBlockedReason: true,
  industry: { select: { deletedAt: true } },
} as const;

/** 批次發布另讀公開內容，提醒未公開的品牌名稱。 */
const batchPublishSelect = {
  ...publishCheckSelect,
  seoTitle: true, seoDescription: true, coverImageAlt: true, caseCoverImageAlt: true, brandName: true, brandPublic: true,
} as const;

/** 批次與排程的發布檢查；這兩個入口都是從未公開轉為公開，已刪除的產業視同未選。 */
function publishProblems(post: {
  title: string; slug: string; excerpt: string; content: string; allowRawHtml: boolean; type: PostType; industryId: string | null; metrics: unknown; casePeriod: string | null; industry?: { deletedAt: Date | null } | null;
}) {
  return checkPublication({
    ...post,
    content: sanitizeContentByMode(post.content, post.allowRawHtml),
    industryId: post.industry?.deletedAt ? null : post.industryId,
    metrics: parseStoredMetrics(post.metrics),
  }).map(problem => problem.message);
}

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
} & CaseWriteData) {
  return {
    ...caseColumns(data),
    // 儲存即代表編輯者看過內容；仍不符條件時排程會再次留下原因
    publishBlockedReason: null,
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
 * 合併前開啟的編輯頁仍會送出來源，改寫成目標，文章才不會掛回已合併的項目。
 */
async function replaceTaxonomy(
  tx: Prisma.TransactionClient,
  postId: string,
  { categoryIds, tagIds }: { categoryIds?: string[] | null; tagIds?: string[] | null }
) {
  if (!categoryIds && !tagIds) return;
  const deleted = { where: { deletedAt: { not: null } }, select: { id: true } };
  // 含已刪除：讀出文章既有的已刪除分類／標籤，儲存後保留關聯讓復原可接回
  const hidden = await tx.post.findUniqueOrThrow({ where: { id: postId }, select: { categories: deleted, tags: deleted } });
  const categories = categoryIds && (await followMerges(tx, "category", categoryIds)).targets;
  const tags = tagIds && (await followMerges(tx, "tag", tagIds)).targets;
  await tx.post.update({
    where: { id: postId },
    data: {
      categories: categories ? { set: [...categories.map((id) => ({ id })), ...hidden.categories] } : undefined,
      tags: tags ? { set: [...tags.map((id) => ({ id })), ...hidden.tags] } : undefined,
    },
    select: { id: true },
  });
}

export const postListItemSelect = {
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
  industryId: true,
  industry: { select: { id: true, name: true, slug: true, enabled: true, deletedAt: true } },
  metrics: true,
  brandName: true,
  brandPublic: true,
  casePeriod: true,
  caseCoverImage: true,
  caseCoverImageAlt: true,
  publishBlockedReason: true,
} as const;

/** 公開紀錄：原始案例欄位一律移除，只留過濾後的 `caseInfo`。 */
export function mapPostRecord<T extends Prisma.PostGetPayload<{ select: typeof postListItemSelect }>>(post: T) {
  const { industry, metrics, brandName, brandPublic, casePeriod, caseCoverImage, caseCoverImageAlt, ...rest } = post;
  const type = mapPostTypeFromPrisma(post.type);
  // 只供後台的欄位
  delete (rest as { industryId?: unknown }).industryId;
  delete (rest as { publishBlockedReason?: unknown }).publishBlockedReason;
  return {
    ...(rest as Omit<typeof rest, "industryId" | "publishBlockedReason">),
    type,
    status: mapPostStatusFromPrisma(post.status),
    caseInfo: toPublicCaseInfo({
      type, industry, metrics, brandName, brandPublic, casePeriod, caseCoverImage, caseCoverImageAlt,
      coverImage: post.coverImage, coverImageAlt: post.coverImageAlt, content: (post as { content?: string }).content,
    }),
  };
}

/** 案例列表：沒有封面的案例才另外讀內文找第一張圖。 */
async function mapCaseList<T extends Prisma.PostGetPayload<{ select: typeof postListItemSelect }>>(rows: T[]) {
  const posts = rows.map(mapPostRecord);
  const covers = await readContentCovers(posts.filter(({ caseInfo }) => caseInfo && !caseInfo.cover).map(({ id }) => id));
  return posts.map((post) => (post.caseInfo && covers.has(post.id)
    ? { ...post, caseInfo: { ...post.caseInfo, cover: covers.get(post.id)! } } : post));
}

/** 後台列表另取是否有未發布的變更；不可加入與公開查詢共用的 `postListItemSelect`。 */
const adminListSelect = { ...postListItemSelect, pendingDraft: { select: { postId: true } } } as const;

/** 未分類：沒有任何使用中的分類。首頁提醒的計數與後台列表篩選共用。 */
const WITHOUT_ACTIVE_CATEGORY = { none: { deletedAt: null } } satisfies Prisma.CategoryListRelationFilter;

/** 後台紀錄：另附完整案例資料。 */
function mapAdminPostRecord<T extends Prisma.PostGetPayload<{ select: typeof postListItemSelect }>>(post: T) {
  return {
    ...mapPostRecord(post),
    caseData: {
      industryId: post.industryId ?? null,
      industry: post.industry ?? null,
      metrics: parseStoredMetrics(post.metrics),
      unreadableMetrics: countUnreadableMetrics(post.metrics),
      brandName: post.brandName ?? null,
      brandPublic: post.brandPublic ?? false,
      casePeriod: post.casePeriod ?? null,
      caseCoverImage: post.caseCoverImage ?? null,
      caseCoverImageAlt: post.caseCoverImageAlt ?? null,
      publishBlockedReason: post.publishBlockedReason ?? null,
    },
  };
}

const fullInclude = {
  ...activeTaxonomy,
  author: true,
  industry: postListItemSelect.industry,
} as const;

/** 生活文章是屬於任一生活分類的文章；專業是其餘全部，含未分類。 */
export function purposeWhere(purpose?: CategoryPurpose): Prisma.PostWhereInput {
  const life = { some: { purpose: "LIFE" as const, deletedAt: null } };
  if (purpose === "LIFE") return { categories: life };
  if (purpose === "PROFESSIONAL") return { NOT: { categories: life } };
  return {};
}

/**
 * 在交易內保存版本並更新文章，回傳寫入後的時間。
 * 取鎖順序固定：媒體引用 → 文章；其他寫入文章的交易須使用相同順序，否則會與刪圖或合併分類互相死結。
 */
export async function writePostWithVersion(
  tx: Prisma.TransactionClient, { id, expectedUpdatedAt, unpublishes, version, update }: VersionedPostUpdate,
): Promise<SavedPostTimes> {
  // 與媒體刪除方共享 advisory lock 互斥，避免在確認媒體無引用後、刪除前寫入新的引用。
  await lockMediaReferencesShared(tx);
  // 取鎖後重驗：引用的媒體若已被（先行提交的）刪除交易軟刪除，須拒絕寫入。
  await assertReferencedMediaUsable(tx, [update.coverImage, update.caseCoverImage, update.ogImage, update.content]);
  // 先鎖住文章：避免同時建立版本快照與更新純量／分類時互相死結，也避免漏記同時改名的舊代稱。
  await lockPosts(tx, [id]);
  const existing = await tx.post.findFirst({ where: { id, deletedAt: null }, select: { id: true, slug: true, industryId: true, publishedAt: true } });
  if (!existing) throw new PostNotFoundError();
  if (unpublishes && await tx.postDraft.findUnique({ where: { postId: id }, select: { postId: true } })) {
    throw conflict("文章有未發布的變更，不能在此時下架，請先發布或捨棄變更");
  }
  await assertIndustry(tx, update, existing.industryId ?? null);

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
  const requestedTime = update.publishedAt === undefined ? keptPublishedAt(update.status, existing.publishedAt) : update.publishedAt;
  const publishedAt = publishedAtOnSave(update.status, requestedTime);
  const result = await tx.post.updateMany({
    where: { id, updatedAt: expectedUpdatedAt, deletedAt: null },
    data: toScalarUpdateData({ ...update, publishedAt }),
  });
  if (result.count === 0) throw new VersionConflictError();

  // 3) 關聯欄位（updateMany 不支援），在樂觀鎖確認後於同一 transaction 內寫入
  await replaceTaxonomy(tx, id, update);
  await recordSlugChange(tx, "POST", id, existing.slug, update.slug);

  // 含已刪除：剛完成 deletedAt: null 樂觀鎖更新後回讀新 updatedAt
  const row = await tx.post.findUnique({ where: { id }, select: { updatedAt: true } });
  return { updatedAt: row?.updatedAt ?? new Date(), publishedAt };
}

/** 後台讀取單篇文章的完整內容；不存在或已刪除時為 `null`。 */
export async function readAdminPost(client: Prisma.TransactionClient, id: string) {
  const post = await client.post.findUnique({
    where: { id },
    include: fullInclude,
  });
  if (!post || post.deletedAt) return null;
  return mapAdminPostRecord(post);
}

/**
 * 移入或移出垃圾桶，回傳是否有符合的文章。
 * 內容沒有改變，維持原更新時間，還原後發布未發布的變更才不會被當成公開內容已更新。
 */
async function setDeletedAt(where: { id: string; deletedAt?: null }, deletedAt: Date | null): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lockPosts(tx, [where.id]);
    // 含已刪除：復原的對象就在垃圾桶中
    const post = await tx.post.findFirst({ where, select: { updatedAt: true } });
    if (!post) return false;
    await tx.post.update({ where: { id: where.id }, data: { deletedAt, updatedAt: post.updatedAt }, select: { id: true } });
    return true;
  });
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
        ...publicPostWhere(new Date(), params?.type),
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
    return mapCaseList(posts);
  },

  async listPublishedPaginated(params) {
    const { pageSize, categorySlug, tag } = params;

    const where = {
      ...publicPostWhere(new Date(), params.type),
      AND: [purposeWhere(params.purpose)],
      industry: params.industrySlug ? { slug: params.industrySlug, deletedAt: null } : undefined,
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

    return { data: await mapCaseList(posts), pagination };
  },

  async listForAdmin(params) {
    const pageSize = Math.max(1, Math.min(params.pageSize, 100));
    const query = params.query?.trim();
    const where = {
      deletedAt: params.deleted ? { not: null } : null,
      AND: params.status ? [adminStatusWhere(params.status, new Date())] : undefined,
      type: params.type,
      featured: params.featured,
      industryId: params.industryId,
      pendingDraft: params.pending ? { isNot: null } : undefined,
      categories: params.categoryId === UNCATEGORIZED_CATEGORY ? WITHOUT_ACTIVE_CATEGORY
        : params.categoryId ? { some: { id: params.categoryId } } : undefined,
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
          // 垃圾桶的「最近更新」是最近刪除；刪除不改變更新時間
          : params.deleted ? { deletedAt: "desc" as const } : { updatedAt: "desc" as const };
    const orderBy = [primaryOrderBy, { id: "desc" as const }];
    const { posts, ...pagination } = await loadPage({ page: params.page, pageSize }, async (page) => {
      const [posts, total] = await Promise.all([
        prisma.post.findMany({
          where,
          orderBy,
          select: adminListSelect,
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.post.count({ where }),
      ]);
      return { posts, total };
    });
    return { data: posts.map(({ pendingDraft, ...post }) => ({ ...mapAdminPostRecord(post), hasPendingChanges: Boolean(pendingDraft) })), pagination };
  },
  async listPublicIndustries() {
    return prisma.industry.findMany({
      where: { deletedAt: null, posts: { some: publicPostWhere(new Date(), "CASE") } },
      select: { name: true, slug: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
  },
  async findIndustryIdBySlug(slug) {
    const industry = await prisma.industry.findFirst({ where: { slug, deletedAt: null }, select: { id: true } });
    return industry?.id ?? null;
  },
  async isFormerCaseSlug(slug) {
    const history = await prisma.slugHistory.findUnique({
      where: { resourceType_slug: { resourceType: "POST", slug } }, select: { resourceId: true },
    });
    if (!history) return false;
    // 含已刪除：垃圾桶中的案例也算舊案例代稱（匯出檔可能早於它撤回公開）
    return (await prisma.post.count({ where: { id: history.resourceId, type: "CASE" } })) > 0;
  },
  async countPublishedUncategorized() {
    return prisma.post.count({ where: { ...publicPostWhere(new Date()), categories: WITHOUT_ACTIVE_CATEGORY } });
  },
  async listPublishedForSitemap() {
    return prisma.post.findMany({
      where: publicPostWhere(new Date(), "ALL"),
      select: { type: true, slug: true, updatedAt: true, publishedAt: true },
      orderBy: { publishedAt: { sort: "desc", nulls: "last" } },
    });
  },
  async listUsedSlugs(prefix) {
    const slug = { startsWith: prefix };
    const [posts, history] = await Promise.all([
      // 含已刪除：垃圾桶內的文章仍占用代稱
      prisma.post.findMany({ where: { slug }, select: { slug: true } }),
      prisma.slugHistory.findMany({ where: { resourceType: "POST", slug }, select: { slug: true } }),
    ]);
    return [...posts, ...history].map(row => row.slug);
  },
  async listPublishedWithFormerSlugs() {
    const posts = await prisma.post.findMany({
      where: publicPostWhere(new Date(), "ALL"),
      select: { id: true, type: true, slug: true, title: true },
      orderBy: { publishedAt: { sort: "desc", nulls: "last" } },
    });
    const history = await prisma.slugHistory.findMany({
      where: { resourceType: "POST", resourceId: { in: posts.map((post) => post.id) } },
      select: { slug: true, resourceId: true },
    });
    const formerSlugs = Map.groupBy(history, (row) => row.resourceId);
    return posts.map((post) => ({ ...post, formerSlugs: (formerSlugs.get(post.id) ?? []).map((row) => row.slug) }));
  },
  async listPublishedForAnalysis() {
    const posts = await prisma.post.findMany({
      where: publicPostWhere(new Date(), "ALL"),
      orderBy: { publishedAt: { sort: "desc", nulls: "last" } },
      select: {
        id: true, type: true, slug: true, title: true, coverImage: true,
        caseCoverImage: true, seoDescription: true, publishedAt: true, updatedAt: true,
        categories: { where: { deletedAt: null }, select: { id: true, name: true, slug: true } },
      },
    });
    const history = await prisma.slugHistory.findMany({
      where: { resourceType: "POST", resourceId: { in: posts.map((post) => post.id) } },
      select: { slug: true, resourceId: true },
    });
    const formerSlugs = Map.groupBy(history, (row) => row.resourceId);
    return posts.map((post) => ({
      ...post, type: mapPostTypeFromPrisma(post.type),
      formerSlugs: (formerSlugs.get(post.id) ?? []).map((row) => row.slug),
    }));
  },
  async getBySlug(slug) {
    const post = await prisma.post.findUnique({
      where: { slug },
      include: fullInclude,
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
  getById: (id) => readAdminPost(prisma, id),
  async listSameCategory({ excludeSlug, categoryIds, take }) {
    const posts = await prisma.post.findMany({
      where: {
        ...publicPostWhere(new Date()),
        slug: { not: excludeSlug },
        categories: { some: { id: { in: categoryIds }, deletedAt: null, purpose: { not: "HIDDEN" } } },
      },
      select: postListItemSelect,
      orderBy: { publishedAt: { sort: "desc", nulls: "last" } },
      take,
    });
    return posts.map(mapPostRecord);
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
    return mapCaseList(posts);
  },
  async create(data) {
    // 與媒體刪除方共享 advisory lock 互斥，避免在確認媒體無引用後、刪除前寫入新的引用。
    return savingPost(data.slug, async (tx) => {
      await lockMediaReferencesShared(tx);
      // 取鎖後重驗：引用的媒體若已被（先行提交的）刪除交易軟刪除，須拒絕寫入。
      await assertReferencedMediaUsable(tx, [data.coverImage, data.caseCoverImage, data.ogImage, data.content]);
      await assertIndustry(tx, data, null);
      // 新增頁可能在合併前開啟，仍送出來源
      const categories = (await followMerges(tx, "category", data.categoryIds ?? [])).targets;
      const tags = (await followMerges(tx, "tag", data.tagIds ?? [])).targets;
      const created = await tx.post.create({
        data: {
          ...caseColumns(data),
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
          publishedAt: publishedAtOnSave(data.status, data.publishedAt),
          seoTitle: data.seoTitle ?? null,
          seoDescription: data.seoDescription ?? null,
          ogImage: data.ogImage ?? null,
          authorId: data.authorId ?? undefined,
          categories: { connect: categories.map((id) => ({ id })) },
          tags: { connect: tags.map((id) => ({ id })) },
        },
        select: { id: true },
      });
      // 寫入後才清除：同時改名的交易提交前，唯一索引讓新建在此等候，之後看得到它留下的舊紀錄
      await claimSlug(tx, "POST", data.slug);
      return created;
    });
  },
  async setFeatured(id, featured) {
    return prisma.$transaction(async (tx) => {
      await lockPosts(tx, [id]);
      const post = await tx.post.findFirst({
        where: { id, deletedAt: null }, select: { status: true, publishedAt: true, deletedAt: true, updatedAt: true },
      });
      if (!post) return null;
      // 公開中的內容維持原更新時間，發布未發布的變更時才不會多一次確認。
      // 未公開文章的編輯頁會一併儲存精選，須改變更新時間，先前開啟的畫面才不會無提示蓋掉
      const updatedAt = isReadablePost(post, { allowDraft: false }) ? post.updatedAt : undefined;
      await tx.post.update({ where: { id }, data: { featured, updatedAt }, select: { id: true } });
      return mapPostStatusFromPrisma(post.status);
    });
  },
  async updateWithVersion(params) {
    try {
      const times = await savingPost(params.update.slug, (tx) => writePostWithVersion(tx, params), params.id);
      return { ok: true as const, id: params.id, ...times };
    } catch (error) {
      if (error instanceof VersionConflictError) return { ok: false as const, reason: "conflict" as const };
      if (error instanceof PostNotFoundError) return { ok: false as const, reason: "not-found" as const };
      throw error;
    }
  },
  async softDelete(id) {
    if (!(await setDeletedAt({ id }, new Date()))) throw notFoundError("文章不存在");
  },
  async restore(id) {
    if (!(await setDeletedAt({ id }, null))) throw notFoundError("文章不存在");
  },

  async batchAction(params) {
    // 逐筆隔離：單筆資料庫更新失敗只讓該筆回報 failed，不使整批 reject，
    // 讓管理員能明確得知哪些成功、哪些失敗，而非整體 500 且已提交部分更新卻無從得知。
    const run = async (id: string): Promise<BatchResult> => {
      const notApplicable = { id, ok: false, error: "not-applicable" } as const;
      try {
        if (params.action === "publish") {
          const draft = { id, deletedAt: null, status: PostStatus.DRAFT };
          const post = await prisma.post.findFirst({ where: draft, select: batchPublishSelect });
          if (!post) return notApplicable;
          const problems = publishProblems(post);
          if (problems.length) return { id, ok: false, error: "blocked", reason: problems.join("；") };
          // 檢查後內容或時間若被修改，`updatedAt` 不符而不發布
          const published = await prisma.post.updateMany({
            where: { ...draft, updatedAt: post.updatedAt },
            data: { status: PostStatus.PUBLISHED, publishedAt: publishedAtOnSave("PUBLISHED", post.publishedAt), publishBlockedReason: null },
          });
          if (published.count === 0) return notApplicable;
          const warning = post.type === "CASE" ? anonymousCaseWarning(post, {
            title: post.title, excerpt: post.excerpt ?? "", content: post.content ?? "",
            seoTitle: post.seoTitle ?? "", seoDescription: post.seoDescription ?? "",
            coverImageAlt: post.coverImageAlt ?? "", metrics: parseStoredMetrics(post.metrics),
            casePeriod: post.casePeriod, caseCoverImageAlt: post.caseCoverImageAlt ?? "",
          })?.description : null;
          return { id, ok: true, ...(warning ? { warning } : {}) };
        }
        return await setDeletedAt({ id, deletedAt: null }, new Date()) ? { id, ok: true } : notApplicable;
      } catch (error) {
        logger.error("posts.batch_action_failed", {
          postId: id,
          action: params.action,
          message: error instanceof Error ? error.message : String(error),
        });
        return { id, ok: false, error: "failed" };
      }
    };
    // 依序處理：每篇各用一個交易，同時開啟會耗盡連線
    const results: BatchResult[] = [];
    for (const id of params.postIds) results.push(await run(id));
    return { count: results.filter((result) => result.ok).length, results };
  },

  async publishDueScheduled(now) {
    const duePosts = await prisma.post.findMany({
      where: { status: PostStatus.SCHEDULED, publishedAt: { lte: now }, deletedAt: null },
      select: publishCheckSelect,
    });
    const scheduledPosts: Array<{ id: string; slug: string; publishedAt: Date | null; type: PostType }> = [];
    const versions: Date[] = [];
    for (const post of duePosts) {
      const reason = publishProblems(post).join("；");
      if (!reason) {
        scheduledPosts.push({ id: post.id, slug: post.slug, publishedAt: post.publishedAt, type: mapPostTypeFromPrisma(post.type) });
        if (post.updatedAt) versions.push(post.updatedAt);
        continue;
      }
      if (reason === post.publishBlockedReason) continue;
      // 維持原更新時間：編輯中的畫面不會因為排程寫入原因而判定衝突
      await prisma.post.updateMany({
        where: { id: post.id, updatedAt: post.updatedAt, status: PostStatus.SCHEDULED },
        data: { publishBlockedReason: reason, updatedAt: post.updatedAt },
      });
    }
    if (scheduledPosts.length === 0) return { count: 0, published: [] };

    const ids = scheduledPosts.map((post) => post.id);
    // 單一原子 updateMany：WHERE 仍完整帶入資格條件，若編輯者在 findMany 後取消排程、
    // 延後 publishedAt 或刪除文章，該筆不會被此次 UPDATE 命中；相較逐筆迴圈，
    // 常數次資料庫往返不隨到期文章數量線性增長。
    const updateResult = await prisma.post.updateMany({
      where: {
        id: { in: ids }, status: PostStatus.SCHEDULED, publishedAt: { lte: now }, deletedAt: null,
        // 檢查後內容若被修改，留待下次排程重新檢查
        updatedAt: versions.length ? { in: versions } : undefined,
      },
      data: { status: PostStatus.PUBLISHED, publishBlockedReason: null },
    });
    if (updateResult.count === 0) return { count: 0, published: [] };

    const publishedRows = await prisma.post.findMany({
      where: { id: { in: ids }, status: PostStatus.PUBLISHED, deletedAt: null },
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
      include: { ...activeTaxonomy, industry: { select: { slug: true } } },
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
      industry: p.industry?.slug ?? null,
      metrics: parseStoredMetrics(p.metrics),
      brandName: p.brandName ?? null,
      brandPublic: p.brandPublic ?? false,
      casePeriod: p.casePeriod ?? null,
      caseCoverImage: p.caseCoverImage ?? null,
      caseCoverImageAlt: p.caseCoverImageAlt ?? null,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    }));
  },
};
