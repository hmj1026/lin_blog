import type { z } from "zod";
import { badRequest, conflict } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { postSchema, importPostSchema } from "@/lib/validations/post.schema";
import { categorySchema } from "@/lib/validations/category.schema";
import { tagSchema } from "@/lib/validations/tag.schema";
import { changeAffectsPublicSite, isPostStatus, isReadablePost, normalizeSlug, type PostStatus, type PostType } from "../domain";
import { brandMentionWarning, casePublishProblems, keepPrivate, type CaseDisclosure, type CaseMetric } from "../domain/case-study";
import { ApiException, CASE_INDUSTRY_CODE } from "@/lib/errors";
import { toPostVersion } from "../domain/post-version";
import type { RevisionContext } from "@/modules/revisions";
import type { AdminPostListParams, AdminPostRecord, CategoryRepository, PostRepository, PostVersionRepository, TagRepository } from "./ports";

export type PostsUseCases = ReturnType<typeof createPostsUseCases>;

/**
 * showRawHtmlToc 只在原始 HTML 模式下有意義；allowRawHtml 為 false 時強制歸零，
 * 避免兩個欄位在資料庫中互相分歧。
 */
function normalizeShowRawHtmlToc(allowRawHtml: boolean, showRawHtmlToc: boolean): boolean {
  return allowRawHtml ? showRawHtmlToc : false;
}

type CoverText = { coverImage: string | null; coverImageAlt?: string | null };

/** 舊版本與舊匯出檔沒有封面替代文字：封面沒換才沿用目前的，避免描述到另一張圖。 */
function restoredCoverAlt(saved: CoverText, current: CoverText) {
  if (saved.coverImageAlt !== undefined) return saved.coverImageAlt;
  return saved.coverImage === current.coverImage ? current.coverImageAlt : null;
}

/** 還原版本時略過已刪除的分類或標籤，並回報名稱。 */
function keepActive(saved: Array<{ id: string; name: string }>, active: Array<{ id: string }>) {
  const ids = new Set(active.map(({ id }) => id));
  return {
    kept: saved.filter(({ id }) => ids.has(id)).map(({ id }) => id),
    skipped: saved.filter(({ id }) => !ids.has(id)).map(({ name }) => name),
  };
}

/** 發布與排程前的檢查；草稿不檢查。 */
function assertPublishable(status: PostStatus, post: Parameters<typeof casePublishProblems>[0], industryMessage?: string) {
  if (status === "DRAFT") return;
  const problems = casePublishProblems(post, industryMessage);
  if (!problems.length) return;
  // 產業問題附代碼，畫面據此把焦點移到該欄位
  const code = post.type === "CASE" && !post.industryId ? CASE_INDUSTRY_CODE : undefined;
  throw new ApiException(problems.join("；"), 400, code);
}

/** 匯入或還原寫入後的案例內容是否帶有未公開的品牌名稱；省略的案例欄位沿用目前值。 */
function writtenBrandWarning(
  text: { title: string; excerpt: string; content: string; seoTitle?: string | null; seoDescription?: string | null; coverImageAlt?: string | null },
  written: CaseDisclosure,
  current: AdminPostRecord | null,
) {
  const previous = current ? disclosureOf(current) : NOTHING_PUBLIC;
  return brandMentionWarning(
    {
      brandName: written.brandName === undefined ? previous.brandName : written.brandName,
      brandPublic: written.brandPublic ?? previous.brandPublic,
    },
    {
      title: text.title, excerpt: text.excerpt, content: text.content,
      seoTitle: text.seoTitle ?? "", seoDescription: text.seoDescription ?? "",
      coverImageAlt: text.coverImageAlt ?? "", metrics: written.metrics ?? previous.metrics,
    },
  );
}

/** 沒有任何公開項目的基準。 */
const NOTHING_PUBLIC = { metrics: [] as CaseMetric[], brandName: null, brandPublic: false };
const UNREADABLE_METRICS_NOTICE = "目前的指標有無法讀取的項目，指標未變更";

/** 版本還原與匯入覆寫比對公開狀態用的目前值。 */
function disclosureOf(post: AdminPostRecord) {
  return {
    metrics: post.caseData?.metrics ?? [],
    brandName: post.caseData?.brandName ?? null,
    brandPublic: post.caseData?.brandPublic ?? false,
  };
}

type CaseInput = { type?: PostType; title: string; industryId?: string | null; metrics?: CaseMetric[] };

/** 更新既有內容時的檢查：省略的欄位沿用目前值；只有原本就是已發布案例可沿用已刪除的產業。 */
function assertPublishableUpdate(status: PostStatus, next: CaseInput, current: AdminPostRecord) {
  const industryId = next.industryId === undefined ? current.caseData?.industryId ?? null : next.industryId;
  const publishedCase = current.status === "PUBLISHED" && current.type === "CASE";
  const deleted = !publishedCase && Boolean(industryId) && industryId === current.caseData?.industryId
    && Boolean(current.caseData?.industry?.deletedAt);
  const industryMessage = deleted ? "原本的產業已刪除，請改選其他產業後再發布"
    : publishedCase ? "請先選擇產業，才能儲存已發布的案例" : undefined;
  assertPublishable(status, {
    type: next.type ?? current.type,
    title: next.title,
    industryId: deleted ? null : industryId,
    metrics: next.metrics ?? current.caseData?.metrics ?? [],
  }, industryMessage);
}

/** 寫入端需要的案例欄位；省略者維持 undefined。 */
function caseFields({ industryId, metrics, brandName, brandPublic }: {
  industryId?: string | null; metrics?: CaseMetric[]; brandName?: string | null; brandPublic?: boolean;
}) {
  return { industryId, metrics, brandName, brandPublic };
}

/**
 * 建立文章模組的 Use Cases
 * 包含文章、分類、標籤的管理邏輯
 * 
 * @param deps - 依賴的 Repositories
 */
export function createPostsUseCases(deps: {
  posts: PostRepository;
  versions: PostVersionRepository;
  categories: CategoryRepository;
  tags: TagRepository;
}) {
  return {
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
     * 搜尋文章
     */
    /**
     * 取得後台管理用的文章列表
     */
    listAdminPosts: (params: AdminPostListParams) => deps.posts.listForAdmin(params),
    /** 有公開案例的產業，供案例列表篩選。 */
    listPublicIndustries: () => deps.posts.listPublicIndustries(),

    /** 計算已發布文章總數 */
    /** 計算活躍文章總數（含草稿） */
    countActivePosts: () => deps.posts.countActive(),
    /** 計算活躍分類總數 */
    countActiveCategories: () => deps.categories.countActive(),
    /** 計算活躍標籤總數 */
    countActiveTags: () => deps.tags.countActive(),
    
    /** 公開中未分類的文章數。 */
    countPublishedUncategorized: () => deps.posts.countPublishedUncategorized(),

    /** 取得給 Sitemap 使用的已發布文章列表 */
    listPublishedForSitemap: () => deps.posts.listPublishedForSitemap(),
    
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
    listRelatedPublishedPosts: async (input: { post: { slug: string; categories: { id: string }[]; tags: { id: string }[] } }) =>
      deps.posts.listRelated({
        excludeSlug: input.post.slug,
        categoryIds: input.post.categories.map((c) => c.id),
        tagIds: input.post.tags.map((t) => t.id),
        take: 3,
      }),
      
    /** 取得活躍分類列表（有文章的分類） */
    listActiveCategories: (params?: Parameters<CategoryRepository["listActive"]>[0]) => deps.categories.listActive(params),
    /** 取得所有分類列表 */
    listAllCategories: () => deps.categories.listAll(),
    /** 根據 Slug 取得分類 */
    getCategoryBySlug: (slug: string) => deps.categories.getBySlug(slug),
    
    /** 取得活躍標籤列表（有文章的標籤） */
    listActiveTags: (params?: Parameters<TagRepository["listActive"]>[0]) => deps.tags.listActive(params),
    /** 取得所有標籤列表 */
    listAllTags: () => deps.tags.listAll(),
    /** 根據名稱或 Slug 搜尋標籤 */
    findTagsBySlugOrName: (value: string) => deps.tags.findBySlugOrName(value),
    /**
     * 建立新文章
     */
    createPost: async (payload: z.infer<typeof postSchema>) => {
      const data = postSchema.parse(payload);
      const allowRawHtml = data.allowRawHtml ?? false;
      const showRawHtmlToc = normalizeShowRawHtmlToc(allowRawHtml, data.showRawHtmlToc ?? false);
      assertPublishable(data.status ?? "DRAFT", {
        type: data.type ?? "ARTICLE", title: data.title, industryId: data.industryId ?? null, metrics: data.metrics ?? [],
      });
      return deps.posts.create({
        ...caseFields(data),
        slug: normalizeSlug(data.slug),
        title: data.title,
        excerpt: data.excerpt,
        content: sanitizeContentByMode(data.content, allowRawHtml),
        allowRawHtml,
        showRawHtmlToc,
        coverImage: data.coverImage,
        coverImageAlt: data.coverImageAlt,
        readingTime: data.readingTime,
        featured: data.featured ?? false,
        type: data.type,
        status: data.status ?? "DRAFT",
        publishedAt: data.publishedAt,
        seoTitle: data.seoTitle ?? null,
        seoDescription: data.seoDescription ?? null,
        ogImage: data.ogImage ?? null,
        authorId: data.authorId,
        categoryIds: data.categoryIds ?? [],
        tagIds: data.tagIds ?? [],
      });
    },
    /**
     * 更新文章
     */
    updatePost: async (id: string, payload: z.infer<typeof postSchema>) => {
      const data = postSchema.parse(payload);
      const allowRawHtml = data.allowRawHtml ?? false;
      const showRawHtmlToc = normalizeShowRawHtmlToc(allowRawHtml, data.showRawHtmlToc ?? false);
      return deps.posts.update(id, {
        ...caseFields(data),
        slug: normalizeSlug(data.slug),
        title: data.title,
        excerpt: data.excerpt,
        content: sanitizeContentByMode(data.content, allowRawHtml),
        allowRawHtml,
        showRawHtmlToc,
        coverImage: data.coverImage,
        coverImageAlt: data.coverImageAlt,
        readingTime: data.readingTime,
        featured: data.featured ?? false,
        type: data.type,
        status: data.status ?? "DRAFT",
        publishedAt: data.publishedAt,
        seoTitle: data.seoTitle ?? null,
        seoDescription: data.seoDescription ?? null,
        ogImage: data.ogImage ?? null,
        authorId: data.authorId,
        categoryIds: data.categoryIds ?? null,
        tagIds: data.tagIds ?? null,
      });
    },
    /**
     * 更新文章並建立新版本
     */
    updatePostWithVersion: async (id: string, payload: z.infer<typeof postSchema>, editorId?: string | null) => {
      const data = postSchema.parse(payload);
      const allowRawHtml = data.allowRawHtml ?? false;
      const showRawHtmlToc = normalizeShowRawHtmlToc(allowRawHtml, data.showRawHtmlToc ?? false);

      const current = await deps.posts.getById(id);
      if (!current) return { ok: false as const, reason: "not-found" as const };

      // 樂觀鎖 token：優先採用前端載入時的 updatedAt（偵測「你看到後他人已改」），
      // 未提供時退回目前資料庫值（僅保證原子性）。
      const expectedUpdatedAt = data.expectedUpdatedAt ?? current.updatedAt;

      const nextStatus = data.status ?? "DRAFT";
      assertPublishableUpdate(nextStatus, data, current);
      const result = await deps.posts.updateWithVersion({
        id,
        expectedUpdatedAt,
        version: {
          ...toPostVersion(current),
          editorId,
        },
        update: {
          ...caseFields(data),
          slug: normalizeSlug(data.slug),
          title: data.title,
          excerpt: data.excerpt,
          content: sanitizeContentByMode(data.content, allowRawHtml),
          allowRawHtml,
          showRawHtmlToc,
          coverImage: data.coverImage,
          coverImageAlt: data.coverImageAlt,
          readingTime: data.readingTime,
          featured: data.featured ?? false,
          type: data.type,
          status: nextStatus,
          publishedAt: data.publishedAt,
          seoTitle: data.seoTitle ?? null,
          seoDescription: data.seoDescription ?? null,
          ogImage: data.ogImage ?? null,
          authorId: data.authorId,
          categoryIds: data.categoryIds ?? null,
          tagIds: data.tagIds ?? null,
        },
      });
      // 是否影響公開頁由呼叫端決定要不要讓快取失效
      return result.ok ? { ...result, affectsPublic: changeAffectsPublicSite(current.status, nextStatus) } : result;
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
    restorePostVersion: async (postId: string, versionId: string, editorId?: string | null) => {
      const version = await deps.versions.getById({ postId, versionId });
      if (!version) return { ok: false as const, error: "version-not-found" as const };

      const post = await deps.posts.getById(postId);
      if (!post) return { ok: false as const, error: "post-not-found" as const };

      // 較早的版本沒有這些欄位，保留文章目前的值
      const extra = version.snapshot ?? post;
      const [categories, tags] = version.snapshot
        ? [
            keepActive(version.snapshot.categories, await deps.categories.listActive()),
            keepActive(version.snapshot.tags, await deps.tags.listActive()),
          ]
        : [];

      const saved = version.snapshot;
      // 目前指標有讀不出的項目時保留原資料，避免覆寫掉
      const unreadable = Boolean(post.caseData?.unreadableMetrics);
      const savedCase = { metrics: unreadable ? undefined : saved?.metrics, brandName: saved?.brandName, brandPublic: saved?.brandPublic };
      const restoredCase = {
        industryId: saved?.industry === undefined ? undefined : saved.industry?.id ?? null,
        ...savedCase,
        // 已撤回公開的品牌名稱與指標不因還原而重新公開
        ...keepPrivate(savedCase, disclosureOf(post)).changes,
      };
      assertPublishableUpdate(post.status, { ...restoredCase, title: version.title }, post);

      // 原子地快照當前文章 + 還原到選定版本；並行更新導致 updatedAt 變動時回 conflict。
      const result = await deps.posts.updateWithVersion({
        id: postId,
        expectedUpdatedAt: post.updatedAt,
        version: {
          ...toPostVersion(post),
          editorId,
        },
        update: {
          ...restoredCase,
          industryRule: "any",
          slug: post.slug,
          title: version.title,
          excerpt: version.excerpt,
          content: version.content,
          allowRawHtml: version.allowRawHtml,
          showRawHtmlToc: normalizeShowRawHtmlToc(version.allowRawHtml, version.showRawHtmlToc),
          status: post.status,
          publishedAt: post.publishedAt,
          coverImage: extra.coverImage,
          coverImageAlt: restoredCoverAlt(extra, post),
          readingTime: extra.readingTime,
          featured: extra.featured,
          seoTitle: extra.seoTitle,
          seoDescription: extra.seoDescription,
          ogImage: extra.ogImage,
          categoryIds: categories?.kept ?? null,
          tagIds: tags?.kept ?? null,
        },
      });

      if (!result.ok) {
        return { ok: false as const, error: result.reason === "conflict" ? ("conflict" as const) : ("post-not-found" as const) };
      }
      const warnings = [
        unreadable && saved?.metrics ? UNREADABLE_METRICS_NOTICE : null,
        post.type === "CASE"
          ? writtenBrandWarning({ ...version, ...extra, title: version.title, excerpt: version.excerpt, content: version.content }, restoredCase, post)
          : null,
      ].filter((warning): warning is string => Boolean(warning));
      return { ok: true as const, skippedCategories: categories?.skipped ?? [], skippedTags: tags?.skipped ?? [], warnings };
    },

    batchPostAction: (params: { action: "publish" | "draft" | "delete"; postIds: string[] }) => deps.posts.batchAction(params),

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
      }>;
      mode?: "skip" | "overwrite";
      editorId?: string | null;
    }) => {
      const mode = params.mode ?? "skip";
      // notices：匯入成功但需要編輯者確認的事項
      const results = { created: 0, updated: 0, skipped: 0, errors: [] as string[], notices: [] as string[] };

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
          const publishedAt = p.publishedAt ? new Date(p.publishedAt) : null;
          const allowRawHtml = p.allowRawHtml ?? false;
          const showRawHtmlToc = normalizeShowRawHtmlToc(allowRawHtml, p.showRawHtmlToc ?? false);

          const overwriting = existing && existing.deletedAt === null;
          if (overwriting && mode === "skip") {
            results.skipped += 1;
            continue;
          }

          const current = overwriting ? await deps.posts.getById(existing.id) : null;
          if (overwriting && !current) throw conflict("文章在匯入期間被更新，請重新匯入");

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
          const incoming = unreadable ? { ...p, metrics: undefined } : p;
          const restricted = baseline ? keepPrivate(incoming, baseline) : null;
          const importedCase = { ...caseFields({ ...incoming, industryId }), ...restricted?.changes, industryRule: "existing" as const };
          /** 寫入成功後列出需要編輯者確認的事項。 */
          const report = () => {
            const hidden = restricted?.hidden.join("、");
            const notices = [
              hidden && (formerCase ? `此代稱屬於改名過的案例，公開設定未套用，${hidden}維持不公開` : `${hidden}需重新確認，已維持不公開`),
              unreadable && p.metrics ? UNREADABLE_METRICS_NOTICE : null,
              (p.type ?? current?.type) === "CASE" ? writtenBrandWarning(p, importedCase, current) : null,
            ];
            results.notices.push(...notices.filter(Boolean).map((notice) => `${slug}：${notice}`));
          };

          if (overwriting && current) {
            assertPublishableUpdate(status, { ...importedCase, type: p.type, title: p.title }, current);
            const saved = await deps.posts.updateWithVersion({
              id: existing.id,
              expectedUpdatedAt: existing.updatedAt,
              version: { ...toPostVersion(current), editorId: params.editorId },
              update: {
                ...importedCase,
                slug,
                title: p.title,
                excerpt: p.excerpt,
                content: sanitizeContentByMode(p.content, allowRawHtml),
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
            report();
            continue;
          }

          assertPublishable(status, {
            type: p.type ?? "ARTICLE", title: p.title, industryId: industryId ?? null, metrics: p.metrics ?? [],
          });
          await deps.posts.create({
            ...importedCase,
            slug,
            title: p.title,
            excerpt: p.excerpt,
            content: sanitizeContentByMode(p.content, allowRawHtml),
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
          report();
        } catch (error) {
          // 只有自己寫的訊息可以給使用者看；資料庫錯誤的原文含欄位與查詢內容
          const known = error instanceof ApiException;
          if (!known) logger.error("posts.import_failed", { slug: p.slug, error });
          results.errors.push(`匯入 ${p.slug} 失敗: ${known ? error.message : "系統發生錯誤，請稍後再試"}`);
        }
      }

      return results;
    },
    createCategory: async (payload: z.infer<typeof categorySchema>) => {
      const data = categorySchema.parse(payload);
      return deps.categories.create(data);
    },
    updateCategory: async (id: string, payload: z.infer<typeof categorySchema>, revision: RevisionContext = { actorId: null }) => {
      const data = categorySchema.parse(payload);
      return deps.categories.update(id, data, revision);
    },
    getCategoryDeletionImpact: async (id: string) => ({
      affectedPosts: await deps.categories.countPostsByCategory(id),
    }),
    removeCategory: async (id: string) => {
      const affectedPosts = await deps.categories.countPostsByCategory(id);
      const removed = await deps.categories.softDelete(id);
      return { ...removed, affectedPosts };
    },
    restoreCategory: (id: string) => deps.categories.restore(id),
    mergeCategory: async (sourceId: string, targetId: string, actorId: string | null = null) => {
      if (sourceId === targetId) throw badRequest("分類不能合併到自身");
      return await deps.categories.merge(sourceId, targetId, actorId);
    },
    undoCategoryMerge: (sourceId: string) => deps.categories.undoMerge(sourceId),
    createTag: async (payload: z.infer<typeof tagSchema>) => {
      const data = tagSchema.parse(payload);
      return deps.tags.create(data);
    },
    updateTag: async (id: string, payload: z.infer<typeof tagSchema>, revision: RevisionContext = { actorId: null }) => {
      const data = tagSchema.parse(payload);
      return deps.tags.update(id, data, revision);
    },
    removeTag: (id: string) => deps.tags.softDelete(id),
    restoreTag: (id: string) => deps.tags.restore(id),
    mergeTag: async (sourceId: string, targetId: string, actorId: string | null = null) => {
      if (sourceId === targetId) throw badRequest("標籤不能合併到自身");
      return await deps.tags.merge(sourceId, targetId, actorId);
    },
    undoTagMerge: (sourceId: string) => deps.tags.undoMerge(sourceId),
  };
}
