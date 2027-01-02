import type { z } from "zod";
import { ApiException, badRequest, PUBLISH_PROBLEM_CODES, conflict } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { postSchema, importPostSchema } from "@/lib/validations/post.schema";
import { changeAffectsPublicSite, isPostStatus, isReadablePost, keptPublishedAt, normalizeSlug, publicationChanges, type PostStatus, type PostType, type PublicationChange } from "../domain";
import { anonymousCaseWarning, brandMentionWarning, keepPrivate, type CaseDisclosure, type CaseMetric } from "../domain/case-study";
import { newSlugError, nextAvailableSlug, slugFromTitle } from "../domain/slug";
import { publishProblems } from "../domain/publish-check";
import { toPostVersion } from "../domain/post-version";
import type { AdminPostListParams, AdminPostRecord, CaseWriteData, CategoryRepository, PostRepository, PostVersionRepository, TagRepository } from "./ports";

/**
 * showRawHtmlToc 只在原始 HTML 模式下有意義；allowRawHtml 為 false 時強制歸零，
 * 避免兩個欄位在資料庫中互相分歧。
 */
function normalizeShowRawHtmlToc(allowRawHtml: boolean, showRawHtmlToc: boolean): boolean {
  return allowRawHtml ? showRawHtmlToc : false;
}

type CaseCoverText = { caseCoverImage?: string | null; caseCoverImageAlt?: string | null };
type CoverText = { coverImage: string | null; coverImageAlt?: string | null };

/** 舊版本與舊匯出檔沒有封面替代文字：封面沒換才沿用目前的，避免描述到另一張圖。 */
function restoredCoverAlt(saved: CoverText, current: CoverText) {
  if (saved.coverImageAlt !== undefined) return saved.coverImageAlt;
  return saved.coverImage === current.coverImage ? current.coverImageAlt : null;
}

/** 案例封面省略代表沿用目前的；只換圖片而沒有文字時不沿用原文字。 */
function restoredCaseCoverAlt(saved: CaseCoverText, current: CaseCoverText | null) {
  if (saved.caseCoverImageAlt !== undefined || saved.caseCoverImage === undefined) return saved.caseCoverImageAlt;
  return saved.caseCoverImage === current?.caseCoverImage ? undefined : null;
}

/** 還原版本時略過已刪除的分類或標籤，並回報名稱。 */
function keepActive(saved: Array<{ id: string; name: string }>, active: Array<{ id: string }>) {
  const ids = new Set(active.map(({ id }) => id));
  return {
    kept: saved.filter(({ id }) => ids.has(id)).map(({ id }) => id),
    skipped: saved.filter(({ id }) => !ids.has(id)).map(({ name }) => name),
  };
}

/** 草稿只檢查新代稱，發布與排程則按欄位順序列出所有問題。 */
function assertPublishable(
  status: PostStatus, post: Parameters<typeof publishProblems>[0], currentSlug?: string, industryMessage?: string,
) {
  const unchanged = currentSlug !== undefined && normalizeSlug(currentSlug) === normalizeSlug(post.slug);
  const slugProblem = unchanged ? undefined : newSlugError(post.slug);
  if (status === "DRAFT") {
    if (slugProblem) throw new ApiException(slugProblem, 400, PUBLISH_PROBLEM_CODES.slug);
    return;
  }
  const problems = publishProblems(post, industryMessage, slugProblem);
  if (!problems.length) return;
  throw new ApiException(problems.map(p => p.message).join("；"), 400, PUBLISH_PROBLEM_CODES[problems[0].field]);
}

/** 匯入或還原寫入後的案例，用來檢查品牌名稱的內容；省略的案例欄位沿用目前值。 */
function writtenBrand(
  text: { title: string; excerpt: string; content: string; seoTitle?: string | null; seoDescription?: string | null; coverImageAlt?: string | null },
  written: CaseDisclosure & CaseCoverText,
  current: AdminPostRecord | null,
) {
  const previous = current ? disclosureOf(current) : NOTHING_PUBLIC;
  return [
    {
      brandName: written.brandName === undefined ? previous.brandName : written.brandName,
      brandPublic: written.brandPublic ?? previous.brandPublic,
    },
    {
      title: text.title, excerpt: text.excerpt, content: text.content,
      seoTitle: text.seoTitle ?? "", seoDescription: text.seoDescription ?? "",
      coverImageAlt: text.coverImageAlt ?? "", metrics: written.metrics ?? previous.metrics,
      casePeriod: written.casePeriod === undefined ? previous.casePeriod : written.casePeriod,
      caseCoverImageAlt: (written.caseCoverImageAlt === undefined ? current?.caseData?.caseCoverImageAlt : written.caseCoverImageAlt) ?? "",
    },
  ] as const;
}

/** 沒有任何公開項目的基準。 */
const NOTHING_PUBLIC = { metrics: [] as CaseMetric[], casePeriod: null, brandName: null, brandPublic: false };
const UNREADABLE_METRICS_NOTICE = "目前的指標有無法讀取的項目，指標未變更";

/** 版本還原與匯入覆寫比對公開狀態用的目前值。 */
function disclosureOf(post: AdminPostRecord) {
  return {
    metrics: post.caseData?.metrics ?? [],
    casePeriod: post.caseData?.casePeriod ?? null,
    brandName: post.caseData?.brandName ?? null,
    brandPublic: post.caseData?.brandPublic ?? false,
  };
}

type CaseInput = {
  type?: PostType;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  industryId?: string | null;
  metrics?: CaseMetric[];
  casePeriod?: string | null;
};

/** 更新既有內容時的檢查：省略的欄位沿用目前值；只有原本就是已發布案例可沿用已刪除的產業。 */
export function assertPublishableUpdate(status: PostStatus, next: CaseInput, current: AdminPostRecord) {
  const industryId = next.industryId === undefined ? current.caseData?.industryId ?? null : next.industryId;
  const publishedCase = current.status === "PUBLISHED" && current.type === "CASE";
  const deleted = !publishedCase && Boolean(industryId) && industryId === current.caseData?.industryId
    && Boolean(current.caseData?.industry?.deletedAt);
  const industryMessage = deleted ? "原本的產業已刪除，請改選其他產業後再發布"
    : publishedCase ? "請先選擇產業，才能儲存已發布的案例" : undefined;
  assertPublishable(status, {
    type: next.type ?? current.type,
    title: next.title, slug: next.slug, excerpt: next.excerpt, content: next.content,
    industryId: deleted ? null : industryId,
    metrics: next.metrics ?? current.caseData?.metrics ?? [],
    casePeriod: next.casePeriod === undefined ? current.caseData?.casePeriod : next.casePeriod,
  }, current.slug, industryMessage);
}

type RestorableVersion = NonNullable<Awaited<ReturnType<PostVersionRepository["getById"]>>>;
type ActiveTaxonomy = Record<"categories" | "tags", Array<{ id: string }>>;

export async function listActiveTaxonomy(deps: { categories: Pick<CategoryRepository, "listActive">; tags: Pick<TagRepository, "listActive"> }): Promise<ActiveTaxonomy> {
  const [categories, tags] = await Promise.all([deps.categories.listActive(), deps.tags.listActive()]);
  return { categories, tags };
}

/**
 * 還原版本要寫入的內容，以及須告知編輯者的事項；不含網址、狀態、發布時間與精選。
 * 版本沒有保存的欄位沿用文章目前的值；`undefined` 與 `null` 的分類、標籤代表不變動。
 */
export function restoredContent(version: RestorableVersion, post: AdminPostRecord, active: ActiveTaxonomy) {
  const saved = version.snapshot;
  // 較早的版本沒有這些欄位，保留文章目前的值
  const extra = saved ?? post;
  const categories = saved ? keepActive(saved.categories, active.categories) : null;
  const tags = saved ? keepActive(saved.tags, active.tags) : null;
  // 目前指標有讀不出的項目時保留原資料，避免覆寫掉
  const unreadable = Boolean(post.caseData?.unreadableMetrics);
  // 期間說明的是指標，兩者一起還原
  const savedCase = { ...(unreadable ? {} : { metrics: saved?.metrics, casePeriod: saved?.casePeriod }), brandName: saved?.brandName, brandPublic: saved?.brandPublic };
  const restoredCase = {
    industryId: saved?.industry === undefined ? undefined : saved.industry?.id ?? null,
    ...savedCase,
    caseCoverImage: saved?.caseCoverImage,
    caseCoverImageAlt: saved?.caseCoverImageAlt,
    // 已撤回公開的品牌名稱與指標不因還原而重新公開
    ...keepPrivate(savedCase, disclosureOf(post)).changes,
  };
  const content = sanitizeContentByMode(version.content, version.allowRawHtml);
  const warnings = [
    unreadable && saved?.metrics ? UNREADABLE_METRICS_NOTICE : null,
    post.type === "CASE"
      ? brandMentionWarning(...writtenBrand({ ...version, ...extra, title: version.title, excerpt: version.excerpt, content }, restoredCase, post))
      : null,
  ].filter((warning): warning is string => Boolean(warning));
  return {
    update: {
      ...restoredCase,
      title: version.title,
      excerpt: version.excerpt,
      content,
      allowRawHtml: version.allowRawHtml,
      showRawHtmlToc: normalizeShowRawHtmlToc(version.allowRawHtml, version.showRawHtmlToc),
      coverImage: extra.coverImage,
      coverImageAlt: restoredCoverAlt(extra, post),
      readingTime: extra.readingTime,
      seoTitle: extra.seoTitle,
      seoDescription: extra.seoDescription,
      ogImage: extra.ogImage,
      categoryIds: categories?.kept ?? null,
      tagIds: tags?.kept ?? null,
    },
    skippedCategories: categories?.skipped ?? [],
    skippedTags: tags?.skipped ?? [],
    warnings,
  };
}

/** 寫入端需要的案例欄位；省略者維持 undefined。 */
function caseFields({ industryId, metrics, brandName, brandPublic, casePeriod, caseCoverImage, caseCoverImageAlt }: Omit<CaseWriteData, "industryRule">) {
  return { industryId, metrics, brandName, brandPublic, casePeriod, caseCoverImage, caseCoverImageAlt };
}

/** 儲存前後的公開狀態與網址改變；省略類型或發布時間時沿用目前值。 */
export function changesOf(
  current: Pick<AdminPostRecord, "status" | "publishedAt" | "slug" | "type"> | null,
  saved: { status: PostStatus; publishedAt?: Date | null; slug: string; type?: PostType },
) {
  return publicationChanges(current && { ...current, slug: normalizeSlug(current.slug) }, {
    status: saved.status,
    slug: saved.slug,
    type: saved.type ?? current?.type ?? "ARTICLE",
    publishedAt: saved.publishedAt === undefined ? current?.publishedAt ?? null : saved.publishedAt,
  });
}

/** 新增與編輯共用的欄位。省略分類與標籤時，新增用空清單，編輯則保留原關聯。 */
export function authoredFields(data: z.infer<typeof postSchema>, status: PostStatus) {
  const allowRawHtml = data.allowRawHtml ?? false;
  return {
    ...caseFields(data),
    slug: normalizeSlug(data.slug),
    title: data.title,
    excerpt: data.excerpt,
    content: sanitizeContentByMode(data.content, allowRawHtml),
    allowRawHtml,
    showRawHtmlToc: normalizeShowRawHtmlToc(allowRawHtml, data.showRawHtmlToc ?? false),
    coverImage: data.coverImage,
    coverImageAlt: data.coverImageAlt,
    readingTime: data.readingTime,
    featured: data.featured ?? false,
    type: data.type,
    status,
    publishedAt: data.publishedAt,
    seoTitle: data.seoTitle ?? null,
    seoDescription: data.seoDescription ?? null,
    ogImage: data.ogImage ?? null,
    authorId: data.authorId,
  };
}

export function createPostAuthoringUseCases(deps: {
  posts: PostRepository;
  versions: PostVersionRepository;
  categories: Pick<CategoryRepository, "listActive">;
  tags: Pick<TagRepository, "listActive">;
}) {
  return {
    async suggestSlug(title: string) {
      const base = slugFromTitle(title);
      if (!base) return "";
      // 預留足夠的尾碼空間，讓截短後的候選代稱也在查詢範圍內。
      const prefix = Array.from(base).slice(0, 60).join("");
      return nextAvailableSlug(base, new Set(await deps.posts.listUsedSlugs(prefix)));
    },
    /** 版本比較需要發佈狀態與時間，已刪除的文章不再提供標題。 */
    listActiveFeaturedPostMetadata: async (ids: string[]) => {
      if (!ids.length) return [];
      return (await deps.posts.listFeaturedPostMetadata(ids)).filter((post) => !post.deletedAt);
    },
    /** 保留已選項目的標題，讓管理者能辨認不再公開的文章。 */
    listFeaturedPostChoices: async (ids: string[]) => {
      if (!ids.length) return [];
      const posts = await deps.posts.listFeaturedPostMetadata(ids);
      return posts.map(post => ({
        id: post.id, title: post.title,
        readable: post.type === "ARTICLE" && isReadablePost(post, { allowDraft: false }),
      }));
    },
    /**
     * 取得已發布的文章列表
     */
    listPublishedPosts: (params?: Parameters<PostRepository["listPublished"]>[0]) =>
      deps.posts.listPublished(params),
    /** 依指定順序取得文章；已下架或尚未發布的略過。 */
    listPublishedPostsByIds: async (ids: string[]) => {
      if (!ids.length) return [];
      const posts = await deps.posts.listPublished({ ids });
      return ids.flatMap((id) => posts.find((post) => post.id === id) ?? []);
    },
    /**
     * 取得分頁後的已發布文章列表
     */
    listPublishedPostsPaginated: (params: Parameters<PostRepository["listPublishedPaginated"]>[0]) =>
      deps.posts.listPublishedPaginated(params),
    /**
     * 取得後台管理用的文章列表
     */
    listAdminPosts: (params: AdminPostListParams) => deps.posts.listForAdmin(params),
    /** 有公開案例的產業，供案例列表篩選。 */
    listPublicIndustries: () => deps.posts.listPublicIndustries(),

    /** 公開中未分類的文章數。 */
    countPublishedUncategorized: () => deps.posts.countPublishedUncategorized(),

    /** 取得給 Sitemap 使用的已發布文章列表 */
    listPublishedForSitemap: () => deps.posts.listPublishedForSitemap(),
    listPublishedWithFormerSlugs: () => deps.posts.listPublishedWithFormerSlugs(),
    listPublishedForAnalysis: () => deps.posts.listPublishedForAnalysis(),

    /** 根據 Slug 取得文章 */
    getPostBySlug: (slug: string) => deps.posts.getBySlug(slug),
    /** 根據 ID 取得文章 */
    getPostById: (id: string) => deps.posts.getById(id),
    /**
     * 取得可閱讀的文章 (已發布或草稿但允許預覽)
     */
    getReadablePostBySlug: async (input: { slug: string; allowDraft: boolean }) => {
      const post = await deps.posts.getBySlug(input.slug);
      if (!post) return null;
      if (!isReadablePost({ status: post.status, deletedAt: post.deletedAt, publishedAt: post.publishedAt }, { allowDraft: input.allowDraft })) return null;
      return post;
    },
    listSameCategoryPosts: async ({ post, take }: { post: { slug: string; categories: { id: string }[] }; take: number }) => {
      if (!post.categories.length) return [];
      return deps.posts.listSameCategory({ excludeSlug: post.slug, categoryIds: post.categories.map(c => c.id), take });
    },
    listRelatedPublishedPosts: async (input: { post: { slug: string; categories: { id: string }[]; tags: { id: string }[] } }) =>
      deps.posts.listRelated({
        excludeSlug: input.post.slug,
        categoryIds: input.post.categories.map((c) => c.id),
        tagIds: input.post.tags.map((t) => t.id),
        take: 3,
      }),

    /**
     * 建立新文章；`changes` 供呼叫端留下發布類紀錄
     */
    createPost: async (payload: z.infer<typeof postSchema>) => {
      const data = postSchema.parse(payload);
      const status = data.status ?? "DRAFT";
      const fields = authoredFields(data, status);
      assertPublishable(status, {
        ...fields, type: data.type ?? "ARTICLE", industryId: data.industryId ?? null, metrics: data.metrics ?? [], casePeriod: data.casePeriod,
      });
      const created = await deps.posts.create({
        ...fields,
        categoryIds: data.categoryIds ?? [],
        tagIds: data.tagIds ?? [],
      });
      return { ...created, changes: changesOf(null, fields) };
    },
    setPostFeatured: async (id: string, featured: boolean) => {
      const status = await deps.posts.setFeatured(id, featured);
      if (!status) return null;
      return { affectsPublic: changeAffectsPublicSite(status, status) };
    },
    /**
     * 更新文章並建立新版本。只用於尚未公開的文章；公開中的內容須先存成未發布的變更（ADR-0012）
     */
    updatePostWithVersion: async (id: string, payload: z.infer<typeof postSchema>, editorId?: string | null) => {
      const data = postSchema.parse(payload);

      const current = await deps.posts.getById(id);
      if (!current) return { ok: false as const, reason: "not-found" as const };
      // 讀取後才公開的文章，更新時間不同，由下方的樂觀鎖擋下
      if (isReadablePost(current, { allowDraft: false })) {
        return { ok: false as const, reason: "public" as const, publishedAt: current.publishedAt };
      }

      // 樂觀鎖 token：優先採用前端載入時的 updatedAt（偵測「你看到後他人已改」），
      // 未提供時退回目前資料庫值（僅保證原子性）。
      const expectedUpdatedAt = data.expectedUpdatedAt ?? current.updatedAt;

      const nextStatus = data.status ?? "DRAFT";
      const fields = authoredFields(data, nextStatus);
      assertPublishableUpdate(nextStatus, fields, current);
      const result = await deps.posts.updateWithVersion({
        id,
        expectedUpdatedAt,
        version: {
          ...toPostVersion(current),
          editorId,
        },
        update: {
          ...fields,
          categoryIds: data.categoryIds ?? null,
          tagIds: data.tagIds ?? null,
        },
      });
      // 是否影響公開頁由呼叫端決定要不要讓快取失效
      return result.ok
        ? {
          ...result,
          /** 儲存後是否公開中；是的話之後的修改須存成未發布的變更。 */
          isPublic: isReadablePost({ status: nextStatus, deletedAt: null, publishedAt: result.publishedAt }, { allowDraft: false }),
          affectsPublic: changeAffectsPublicSite(current.status, nextStatus),
          changes: changesOf(current, { ...fields, publishedAt: result.publishedAt }),
        }
        : result;
    },
    removePost: (id: string) => deps.posts.softDelete(id),
    restorePost: (id: string) => deps.posts.restore(id),
    listPostVersions: async (postId: string) => {
      const post = await deps.posts.getById(postId);
      if (!post) return null;
      const versions = await deps.versions.listByPostId(postId);
      return { post: { id: post.id, title: post.title }, versions };
    },
    getPostVersion: (postId: string, versionId: string) => deps.versions.getById({ postId, versionId }),
    /** 只用於尚未公開的文章；公開中的文章還原到未發布的變更，見 `post-draft.use-cases.ts` 的 `restoreVersion`。 */
    restorePostVersion: async (postId: string, versionId: string, editorId?: string | null) => {
      const version = await deps.versions.getById({ postId, versionId });
      if (!version) return { ok: false as const, error: "version-not-found" as const };

      const post = await deps.posts.getById(postId);
      if (!post) return { ok: false as const, error: "post-not-found" as const };

      if (isReadablePost(post, { allowDraft: false })) return { ok: false as const, error: "public" as const };

      const { update, ...report } = restoredContent(version, post, await listActiveTaxonomy(deps));
      assertPublishableUpdate(post.status, { ...update, slug: post.slug }, post);

      // 原子地快照當前文章 + 還原到選定版本；並行更新導致 updatedAt 變動時回 conflict。
      const result = await deps.posts.updateWithVersion({
        id: postId,
        expectedUpdatedAt: post.updatedAt,
        version: {
          ...toPostVersion(post),
          editorId,
        },
        update: {
          ...update,
          industryRule: "any",
          slug: post.slug,
          status: post.status,
          publishedAt: post.publishedAt,
          featured: (version.snapshot ?? post).featured,
        },
      });

      if (!result.ok) {
        return { ok: false as const, error: result.reason === "conflict" ? ("conflict" as const) : ("post-not-found" as const) };
      }
      return { ok: true as const, ...report };
    },

    /** 改回草稿須併入未發布的變更，見 `post-draft.use-cases.ts` 的 `withdraw`。 */
    batchPostAction: (params: { action: "publish" | "delete"; postIds: string[] }) => deps.posts.batchAction(params),

    publishScheduledPosts: (now = new Date()) => deps.posts.publishDueScheduled(now),

    exportPosts: (params: { ids?: string[] }) => deps.posts.listForExport({ ids: params.ids, orderBy: "createdAtDesc" }),

    importPosts: async (params: {
      posts: Array<{
        slug: string;
        title: string;
        excerpt: string;
        content: string;
        coverImage?: string | null;
        coverImageAlt?: string | null;
        readingTime?: string | null;
        featured?: boolean;
        type?: string;
        status?: string;
        publishedAt?: string | null;
        seoTitle?: string | null;
        seoDescription?: string | null;
        ogImage?: string | null;
        allowRawHtml?: boolean;
        showRawHtmlToc?: boolean;
        industry?: string | null;
        metrics?: unknown;
        brandName?: string | null;
        brandPublic?: boolean;
        casePeriod?: string | null;
        caseCoverImage?: string | null;
        caseCoverImageAlt?: string | null;
      }>;
      mode?: "skip" | "overwrite";
      editorId?: string | null;
    }) => {
      const mode = params.mode ?? "skip";
      // notices：匯入成功但需要編輯者確認的事項
      const results = { created: 0, updated: 0, skipped: 0, errors: [] as string[], notices: [] as string[] };
      const changed: Array<PublicationChange & { id: string }> = [];

      for (const rawPost of params.posts) {
        // 逐篇嚴格驗證：非布林旗標/缺欄位一律回報 validation error，不做 truthy coercion 也不寫入。
        const parsed = importPostSchema.safeParse(rawPost);
        if (!parsed.success) {
          const label = (rawPost as { slug?: string; title?: string }).slug
            || (rawPost as { slug?: string; title?: string }).title
            || "unknown";
          results.errors.push(`文章驗證失敗: ${label} - ${parsed.error.issues[0]?.message ?? "invalid"}`);
          continue;
        }
        const p = parsed.data;

        try {
          const slug = normalizeSlug(p.slug);
          const existing = await deps.posts.getBySlug(slug);
          const status = p.status && isPostStatus(p.status) ? p.status : "DRAFT";
          const allowRawHtml = p.allowRawHtml ?? false;
          const showRawHtmlToc = normalizeShowRawHtmlToc(allowRawHtml, p.showRawHtmlToc ?? false);

          const overwriting = existing && existing.deletedAt === null;
          if (overwriting && mode === "skip") {
            results.skipped += 1;
            continue;
          }

          const current = overwriting ? await deps.posts.getById(existing.id) : null;
          if (overwriting && !current) throw conflict("文章在匯入期間被更新，請重新匯入");
          const publishedAt = p.publishedAt ? new Date(p.publishedAt) : keptPublishedAt(status, current?.publishedAt ?? null);

          let industryId: string | null | undefined;
          if (p.industry) {
            // 沿用該篇目前的產業時不重新查詢：已刪除的產業仍保留關聯
            industryId = current?.caseData?.industry?.slug === p.industry
              ? current.caseData.industryId
              : await deps.posts.findIndustryIdBySlug(p.industry);
            if (!industryId) throw badRequest(`產業不存在或已刪除，請先建立或還原：${p.industry}`);
          } else if (p.industry === null) {
            industryId = null;
          }
          // 覆寫既有內容不可把不公開改為公開；新建照匯出檔。
          // 代稱曾屬於改名過的案例時，檔案可能早於撤回公開，視同目前全部不公開
          const formerCase = !current && await deps.posts.isFormerCaseSlug(slug);
          const baseline = current ? disclosureOf(current) : formerCase ? NOTHING_PUBLIC : null;
          const unreadable = Boolean(current?.caseData?.unreadableMetrics);
          const incoming = {
            ...p, ...(unreadable && { metrics: undefined, casePeriod: undefined }),
            caseCoverImageAlt: restoredCaseCoverAlt(p, current?.caseData ?? null),
          };
          const restricted = baseline ? keepPrivate(incoming, baseline) : null;
          const importedCase = { ...caseFields({ ...incoming, industryId }), ...restricted?.changes, industryRule: "existing" as const };
          /** 寫入成功後列出需要編輯者確認的事項。 */
          const report = () => {
            const hidden = restricted?.hidden.join("、");
            const brand = (p.type ?? current?.type) === "CASE" ? writtenBrand(p, importedCase, current) : null;
            const notices = [
              hidden && (formerCase ? `此代稱屬於改名過的案例，公開設定未套用，${hidden}維持不公開` : `${hidden}需重新確認，已維持不公開`),
              unreadable && p.metrics ? UNREADABLE_METRICS_NOTICE : null,
              // 發布或排程的匿名案例一律提醒，與批次發布相同；草稿只在出現品牌名稱時提醒
              brand && (status === "DRAFT" ? brandMentionWarning(...brand) : anonymousCaseWarning(...brand)?.description),
            ];
            results.notices.push(...notices.filter(Boolean).map((notice) => `${slug}：${notice}`));
          };

          const content = sanitizeContentByMode(p.content, allowRawHtml);
          if (overwriting && current) {
            assertPublishableUpdate(status, { ...importedCase, type: p.type, title: p.title, slug, excerpt: p.excerpt, content }, current);
            const saved = await deps.posts.updateWithVersion({
              id: existing.id,
              expectedUpdatedAt: existing.updatedAt,
              unpublishes: isReadablePost(current, { allowDraft: false })
                && !isReadablePost({ status, publishedAt, deletedAt: null }, { allowDraft: false }),
              version: { ...toPostVersion(current), editorId: params.editorId },
              update: {
                ...importedCase,
                slug,
                title: p.title,
                excerpt: p.excerpt,
                content,
                allowRawHtml,
                showRawHtmlToc,
                coverImage: p.coverImage ?? null,
                coverImageAlt: restoredCoverAlt({ coverImage: p.coverImage ?? null, coverImageAlt: p.coverImageAlt }, existing),
                readingTime: p.readingTime ?? null,
                featured: p.featured ?? false,
                type: p.type,
                status,
                publishedAt,
                seoTitle: p.seoTitle ?? null,
                seoDescription: p.seoDescription ?? null,
                ogImage: p.ogImage ?? null,
                categoryIds: null,
                tagIds: null,
              },
            });
            if (!saved.ok) throw conflict("文章在匯入期間被更新，請重新匯入");
            results.updated += 1;
            changed.push(...changesOf(current, { status, publishedAt, slug, type: p.type }).map((change) => ({ id: current.id, ...change })));
            report();
            continue;
          }

          assertPublishable(status, {
            type: p.type ?? "ARTICLE", title: p.title, slug, excerpt: p.excerpt, content,
            industryId: industryId ?? null, metrics: importedCase.metrics ?? [], casePeriod: importedCase.casePeriod,
          });
          const created = await deps.posts.create({
            ...importedCase,
            slug,
            title: p.title,
            excerpt: p.excerpt,
            content,
            allowRawHtml,
            showRawHtmlToc,
            coverImage: p.coverImage ?? null,
            coverImageAlt: p.coverImageAlt ?? null,
            readingTime: p.readingTime ?? null,
            featured: p.featured ?? false,
            type: p.type,
            status,
            publishedAt,
            seoTitle: p.seoTitle ?? null,
            seoDescription: p.seoDescription ?? null,
            ogImage: p.ogImage ?? null,
            categoryIds: [],
            tagIds: [],
          });
          results.created += 1;
          changed.push(...changesOf(null, { status, publishedAt, slug, type: p.type }).map((change) => ({ id: created.id, ...change })));
          report();
        } catch (error) {
          // 只有自己寫的訊息可以給使用者看；資料庫錯誤的原文含欄位與查詢內容
          const known = error instanceof ApiException;
          if (!known) logger.error("posts.import_failed", { slug: p.slug, error });
          results.errors.push(`匯入 ${p.slug} 失敗: ${known ? error.message : "系統發生錯誤，請稍後再試"}`);
        }
      }

      return { ...results, publicationChanges: changed };
    },
  };
}
