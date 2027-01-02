import type { RevisionContext } from "@/modules/revisions";
import type { CategoryPurpose, PostStatus, PostType } from "../domain";
import type { CaseMetric, PublicCaseInfo } from "../domain/case-study";
import type { IndustryInput } from "../domain/industry";
import type { PostVersionSnapshot } from "../domain/post-version";

export type PostAuthorRecord = {
  id: string;
  name: string | null;
  email: string | null;
  deletedAt: Date | null;
};

export type PostVersionEditorRecord = {
  name: string | null;
  email: string | null;
};

export type CategoryRecord = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  showInNav: boolean;
  navOrder: number;
  purpose: CategoryPurpose;
  deletedAt: Date | null;
  postCount?: number;
  /** 因合併而刪除且仍可撤銷時，為目標的名稱。 */
  mergedInto?: string;
};

export type TagRecord = {
  id: string;
  slug: string;
  name: string;
  deletedAt: Date | null;
  postCount?: number;
  /** 因合併而刪除且仍可撤銷時，為目標的名稱。 */
  mergedInto?: string;
};

/**
 * 文章上的分類與標籤，只含使用中的項目。
 * 由 repository 排除已刪除的，所以沒有 `deletedAt`，使用端不必再過濾。
 */
export type PostCategoryRecord = Omit<CategoryRecord, "deletedAt" | "postCount" | "mergedInto">;
export type PostTagRecord = Omit<TagRecord, "deletedAt" | "postCount" | "mergedInto">;

export type PostRecord = {
  type: PostType;
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  coverImage: string | null;
  coverImageAlt: string | null;
  readingTime: string | null;
  featured: boolean;
  allowRawHtml: boolean;
  showRawHtmlToc: boolean;
  status: PostStatus;
  publishedAt: Date | null;
  // SEO 欄位
  seoTitle: string | null;
  seoDescription: string | null;
  ogImage: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  author: PostAuthorRecord | null;
  categories: PostCategoryRecord[];
  tags: PostTagRecord[];
  /** 已過濾的案例資料，可直接給訪客；文章為 null。 */
  caseInfo?: PublicCaseInfo | null;
  /** 公開紀錄永遠沒有內部資料：讓後台紀錄無法直接當公開紀錄傳遞。 */
  caseData?: never;
};

/** 案例的完整資料，含不公開的指標、來源備註與品牌名稱；只給有 posts:write 的後台。 */
export type PostCaseData = {
  industryId: string | null;
  industry: { id: string; name: string; slug: string; enabled: boolean; deletedAt: Date | null } | null;
  metrics: CaseMetric[];
  /** 儲存的指標中格式不符而未列入 `metrics` 的項目數。 */
  unreadableMetrics?: number;
  brandName: string | null;
  brandPublic: boolean;
  /** 空白時前台沿用指標各自的舊期間。 */
  casePeriod: string | null;
  caseCoverImage: string | null;
  caseCoverImageAlt: string | null;
  publishBlockedReason: string | null;
};

export type AdminPostRecord = Omit<PostRecord, "caseData"> & { caseData: PostCaseData };

export type PublishedPostIdentity = Pick<PostRecord, "id" | "type" | "slug" | "title"> & { formerSlugs: string[] };

export type PublishedPostAnalysisRecord = PublishedPostIdentity & {
  coverImage: string | null;
  caseCoverImage: string | null;
  seoDescription: string | null;
  publishedAt: Date | null;
  updatedAt: Date;
  categories: Array<{ id: string; name: string; slug: string }>;
};

export type PostListItemRecord = Omit<PostRecord, "content">;
export type AdminPostListItemRecord = Omit<AdminPostRecord, "content"> & {
  /** 有未發布的變更；包含下架後殘留的。 */
  hasPendingChanges: boolean;
};

/**
 * 寫入時指定產業的限制：`selectable` 只接受啟用中的產業（預設），`existing` 另接受停用者（匯入），
 * `any` 包含已刪除者（版本還原）。沿用文章目前的產業一律接受。
 */
export type IndustryRule = "selectable" | "existing" | "any";

/** 省略的欄位代表不變動。 */
export type CaseWriteData = {
  industryId?: string | null;
  industryRule?: IndustryRule;
  metrics?: CaseMetric[];
  brandName?: string | null;
  brandPublic?: boolean;
  casePeriod?: string | null;
  caseCoverImage?: string | null;
  caseCoverImageAlt?: string | null;
};

/** `warning` 是已發布但需要編輯者確認的事項，不阻擋。 */
export type BatchResult = { id: string; ok: boolean; error?: "not-applicable" | "failed" | "blocked"; reason?: string; warning?: string };

export type PostVersionRecord = {
  id: string;
  postId: string;
  title: string;
  excerpt: string;
  content: string;
  allowRawHtml: boolean;
  showRawHtmlToc: boolean;
  /** 封面、SEO、分類等欄位；較早的版本沒有保存，為 null。 */
  snapshot: PostVersionSnapshot | null;
  editor: PostVersionEditorRecord | null;
  createdAt: Date;
};

export type PaginatedResult<T> = {
  data: T[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

export type AdminPostSort = "updated-desc" | "created-desc" | "published-desc" | "title-asc";

export type AdminPostListParams = {
  query?: string;
  type?: PostType;
  status?: PostStatus;
  categoryId?: string;
  tagId?: string;
  featured?: boolean;
  industryId?: string;
  /** 只列有未發布變更的文章。 */
  pending?: boolean;
  deleted: boolean;
  sort: AdminPostSort;
  page: number;
  pageSize: number;
};

export type PublishedPostFilter = {
  /** 省略時只取文章。 */
  type?: PostType;
  categorySlug?: string;
  tag?: string;
  featured?: boolean;
  /** 只取這些文章；不保證回傳順序。 */
  ids?: string[];
  /** 不列這些文章；在查詢時排除，篇數不會因此變少。 */
  excludeIds?: string[];
  /** 屬於任一指定分類；空陣列等於不限制。 */
  categoryIds?: string[];
  /** LIFE：屬於任一生活分類；PROFESSIONAL：其餘文章，包含未分類。 */
  purpose?: CategoryPurpose;
  take?: number;
};

/** 篇數不含垃圾桶中的文章；分類另回傳復原後是否顯示於導覽。 */
export type MergeUndoResult = { id: string; movedPosts: number; skippedPosts: number; showInNav?: boolean };

export type VersionedPostUpdate = Parameters<PostRepository["updateWithVersion"]>[0];

/** 寫入後的時間；`publishedAt` 可能由系統填入，見 `publishedAtOnSave`。 */
export type SavedPostTimes = { updatedAt: Date; publishedAt: Date | null };

export interface PostRepository {
  listPublished(params?: PublishedPostFilter): Promise<PostListItemRecord[]>;
  listPublishedPaginated(params: {
    type?: PostType;
    page: number;
    pageSize: number;
    categorySlug?: string;
    tag?: string;
    /** 與 `PublishedPostFilter.purpose` 相同的劃分。 */
    purpose?: CategoryPurpose;
    industrySlug?: string;
  }): Promise<PaginatedResult<PostListItemRecord>>;
  listForAdmin(params: AdminPostListParams): Promise<PaginatedResult<AdminPostListItemRecord>>;
  /** 至少有一篇公開案例的產業，依後台排序。 */
  listPublicIndustries(): Promise<Array<{ name: string; slug: string }>>;
  /** 匯入用：未刪除的產業。 */
  findIndustryIdBySlug(slug: string): Promise<string | null>;
  /** 匯入用：代稱是否為某篇案例改名前使用的代稱。 */
  isFormerCaseSlug(slug: string): Promise<boolean>;
  /** 公開中但沒有任何未刪除分類的文章數。 */
  countPublishedUncategorized(): Promise<number>;
  listPublishedForSitemap(): Promise<Array<{ type: PostType; slug: string; updatedAt: Date; publishedAt: Date | null }>>;
  /** 包含垃圾桶文章與歷史紀錄占用的代稱。 */
  listUsedSlugs(prefix: string): Promise<string[]>;
  /** 公開中的文章與案例，附改名前的代稱；供流量報表對應進站網址。 */
  listPublishedWithFormerSlugs(): Promise<PublishedPostIdentity[]>;
  listPublishedForAnalysis(): Promise<PublishedPostAnalysisRecord[]>;
  getBySlug(slug: string): Promise<PostRecord | null>;
  /** 僅供後台辨識已選精選，包含軟刪除項目。 */
  listFeaturedPostMetadata(ids: string[]): Promise<Array<Pick<PostRecord, "id" | "title" | "type" | "status" | "publishedAt" | "deletedAt">>>;
  getById(id: string): Promise<AdminPostRecord | null>;
  listSameCategory(params: { excludeSlug: string; categoryIds: string[]; take: number }): Promise<PostListItemRecord[]>;
  listRelated(params: {
    excludeSlug: string;
    categoryIds: string[];
    tagIds: string[];
    take: number;
  }): Promise<PostListItemRecord[]>;
  create(data: {
    slug: string;
    title: string;
    excerpt: string;
    content: string;
    type?: PostType;
    coverImage?: string | null;
    coverImageAlt?: string | null;
    readingTime?: string | null;
    featured?: boolean;
    allowRawHtml?: boolean;
    showRawHtmlToc?: boolean;
    status: PostStatus;
    publishedAt?: Date | null;
    seoTitle?: string | null;
    seoDescription?: string | null;
    ogImage?: string | null;
    authorId?: string | null;
    categoryIds?: string[];
    tagIds?: string[];
  } & CaseWriteData): Promise<{ id: string }>;
  /** 只切換精選，回傳寫入當下的發布狀態；文章不存在或已刪除時回傳 null。公開中的文章不改變更新時間。 */
  setFeatured(id: string, featured: boolean): Promise<PostStatus | null>;
  /** 移到垃圾桶與復原都不改變內容，更新時間不變；文章不存在時丟出 404。 */
  softDelete(id: string): Promise<void>;
  restore(id: string): Promise<void>;

  /**
   * 原子地「快照當前文章版本 + 樂觀鎖更新文章」。
   * 於單一 transaction 內先寫入 version 快照，再以 `updatedAt === expectedUpdatedAt`
   * 為條件更新文章；條件不符（他人已更新）回 `conflict`，文章不存在回 `not-found`，
   * 兩者皆會 rollback 版本快照，避免版本歷史在並行更新／還原時遺失內容。
   */
  updateWithVersion(params: {
    id: string;
    expectedUpdatedAt: Date;
    /** 會讓公開中的文章下架；有未發布的變更時丟出 409，不寫入。 */
    unpublishes?: boolean;
    version: {
      title: string;
      excerpt: string;
      content: string;
      allowRawHtml?: boolean;
      showRawHtmlToc?: boolean;
      snapshot?: PostVersionSnapshot;
      editorId?: string | null;
    };
    update: {
      slug: string;
      title: string;
      excerpt: string;
      content: string;
      type?: PostType;
      coverImage?: string | null;
      coverImageAlt?: string | null;
      readingTime?: string | null;
      featured?: boolean;
      allowRawHtml?: boolean;
      showRawHtmlToc?: boolean;
      status: PostStatus;
      publishedAt?: Date | null;
      seoTitle?: string | null;
      seoDescription?: string | null;
      ogImage?: string | null;
      authorId?: string | null;
      categoryIds?: string[] | null;
      tagIds?: string[] | null;
    } & CaseWriteData;
  }): Promise<({ ok: true; id: string } & SavedPostTimes) | { ok: false; reason: "conflict" | "not-found" }>;

  batchAction(params: { action: "publish" | "delete"; postIds: string[] }): Promise<{
    count: number;
    results: BatchResult[];
  }>;
  publishDueScheduled(now: Date): Promise<{ count: number; published: Array<{ id: string; slug: string; publishedAt: Date | null; type: PostType }> }>;
  listForExport(params: { ids?: string[]; orderBy?: "createdAtDesc" }): Promise<
    Array<{
      slug: string;
      title: string;
      excerpt: string;
      content: string;
      coverImage: string | null;
      coverImageAlt: string | null;
      readingTime: string | null;
      featured: boolean;
      allowRawHtml: boolean;
      showRawHtmlToc: boolean;
      type: PostType;
      status: PostStatus;
      publishedAt: Date | null;
      seoTitle: string | null;
      seoDescription: string | null;
      ogImage: string | null;
      categories: Array<{ slug: string; name: string }>;
      tags: Array<{ slug: string; name: string }>;
      /** 產業代稱。 */
      industry: string | null;
      metrics: CaseMetric[];
      brandName: string | null;
      brandPublic: boolean;
      casePeriod: string | null;
      caseCoverImage: string | null;
      caseCoverImageAlt: string | null;
      createdAt: Date;
      updatedAt: Date;
    }>
  >;
}

/** 未發布的變更保存的完整可編輯內容；`metrics` 省略代表含無法讀取的項目，寫入時不變動原資料。 */
export type PostDraftContent = Pick<PostRecord,
  "slug" | "title" | "excerpt" | "content" | "coverImage" | "coverImageAlt" | "readingTime" | "allowRawHtml" | "showRawHtmlToc"
  | "type" | "publishedAt" | "seoTitle" | "seoDescription" | "ogImage"
> & Pick<PostCaseData, "industryId" | "brandName" | "brandPublic" | "casePeriod" | "caseCoverImage" | "caseCoverImageAlt"> & {
  metrics?: CaseMetric[];
  categoryIds: string[];
  tagIds: string[];
};

export type PostDraftRecord = {
  content: PostDraftContent;
  revision: number;
  /** 內容依據的公開版本，即當時文章的 `updatedAt`。 */
  basePublicUpdatedAt: Date;
  editorName: string | null;
  updatedAt: Date;
};

/** 發布時可使用的識別碼，以及因已刪除而略過的項目名稱。 */
export type UsableTaxonomy = { active: string[]; skipped: string[] };

/** 持有文章鎖的交易；文章與未發布的變更在此期間不會被其他寫入改變。 */
export interface PostDraftSession {
  post: AdminPostRecord;
  get(): Promise<PostDraftRecord | null>;
  put(data: Pick<PostDraftRecord, "content" | "basePublicUpdatedAt"> & { editorId: string | null }): Promise<PostDraftRecord>;
  delete(): Promise<void>;
  /** 已合併的項目改用目前有效的目標；已刪除且沒有目標的略過。 */
  taxonomy(ids: Pick<PostDraftContent, "categoryIds" | "tagIds">): Promise<{ categories: UsableTaxonomy; tags: UsableTaxonomy }>;
  /** 只改為草稿，內容不變也不建版本。 */
  unpublish(): Promise<void>;
  /** 保存版本並更新文章；代稱被占用時整筆交易回滾並指出占用者。 */
  publish(data: Pick<VersionedPostUpdate, "version" | "update">): Promise<SavedPostTimes>;
}

export interface PostDraftRepository {
  /** 含已下架文章殘留的變更，後台才看得到並能捨棄；垃圾桶中的文章除外。 */
  get(postId: string): Promise<PostDraftRecord | null>;
  /** 以公開代稱讀取套用未發布變更後的內容，格式同公開紀錄；呼叫端須先確認有預覽權限。 */
  getPreview(slug: string): Promise<PostRecord | null>;
  /** 文章不存在或已刪除時丟出 404。 */
  locked<T>(postId: string, work: (session: PostDraftSession) => Promise<T>): Promise<T>;
}

export interface PostVersionRepository {
  listByPostId(postId: string): Promise<PostVersionRecord[]>;
  getById(params: { postId: string; versionId: string }): Promise<PostVersionRecord | null>;
  create(data: {
    postId: string;
    title: string;
    excerpt: string;
    content: string;
    allowRawHtml?: boolean;
    showRawHtmlToc?: boolean;
    editorId?: string | null;
  }): Promise<{ id: string }>;
}

export type IndustryRecord = {
  id: string;
  slug: string;
  name: string;
  enabled: boolean;
  deletedAt: Date | null;
  /** 未刪除的案例數，含草稿。 */
  caseCount: number;
};

/** 省略 `enabled` 代表新增時啟用、更新時不變。 */
export type IndustryWrite = Omit<IndustryInput, "enabled"> & { enabled?: boolean };

export type SaveIndustryResult = { status: "saved"; record: IndustryRecord } | { status: "duplicate" } | { status: "missing" };

export interface IndustryRepository {
  list(): Promise<IndustryRecord[]>;
  create(data: IndustryWrite): Promise<SaveIndustryResult>;
  update(id: string, data: IndustryWrite, revision: RevisionContext): Promise<SaveIndustryResult>;
  /** 軟刪除或還原；狀態沒有改變時回傳 false。 */
  setDeleted(id: string, deletedAt: Date | null): Promise<boolean>;
  reorder(ids: string[]): Promise<void>;
}

export type SaveTaxonomyResult<T> =
  | { status: "saved"; record: T }
  | { status: "duplicate"; deletedOccupantName?: string }
  | { status: "missing" };

export type SaveCategoryResult = SaveTaxonomyResult<CategoryRecord>;
export type SaveTagResult = SaveTaxonomyResult<TagRecord>;

export interface CategoryRepository {
  /** `visibleOnly`：排除隱藏分類，公開畫面使用。`withPublicPosts`：只列有該用途公開文章的分類。 */
  listActive(params?: { showInNav?: boolean; purpose?: CategoryPurpose; visibleOnly?: boolean; withPublicPosts?: boolean }): Promise<CategoryRecord[]>;
  listAll(): Promise<CategoryRecord[]>;
  getBySlug(slug: string): Promise<CategoryRecord | null>;
  create(data: { slug: string; name: string; showInNav?: boolean; purpose?: CategoryPurpose; navOrder?: number }): Promise<SaveCategoryResult>;
  update(
    id: string,
    data: { slug: string; name: string; showInNav?: boolean; purpose?: CategoryPurpose; navOrder?: number; deletedAt?: Date | null },
    revision: RevisionContext
  ): Promise<SaveCategoryResult>;
  softDelete(id: string): Promise<CategoryRecord | null>;
  restore(id: string): Promise<CategoryRecord | null>;
  countPostsByCategory(categoryId: string): Promise<number>;
  merge(sourceId: string, targetId: string, actorId: string | null): Promise<{ id: string; movedPosts: number }>;
  /** 撤銷使來源被刪除的那次合併；合併後調整過的文章保持現狀並計入 skippedPosts。 */
  undoMerge(sourceId: string): Promise<MergeUndoResult>;
}

export interface TagRepository {
  /** `professionalOnly`：只列有公開專業文章的標籤，文章總覽使用。 */
  listActive(params?: { professionalOnly?: boolean }): Promise<TagRecord[]>;
  listAll(): Promise<TagRecord[]>;
  findBySlugOrName(value: string): Promise<TagRecord[]>;
  create(data: { slug: string; name: string }): Promise<SaveTagResult>;
  update(id: string, data: { slug: string; name: string; deletedAt?: Date | null }, revision: RevisionContext): Promise<SaveTagResult>;
  softDelete(id: string): Promise<TagRecord | null>;
  restore(id: string): Promise<TagRecord | null>;
  merge(sourceId: string, targetId: string, actorId: string | null): Promise<{ id: string; movedPosts: number }>;
  /** 撤銷使來源被刪除的那次合併；合併後調整過的文章保持現狀並計入 skippedPosts。 */
  undoMerge(sourceId: string): Promise<MergeUndoResult>;
}
