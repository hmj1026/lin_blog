import type { RevisionContext } from "@/modules/revisions";
import type { CategoryPurpose, PostStatus, PostType } from "../domain";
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
};

export type PostListItemRecord = Omit<PostRecord, "content">;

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
  deleted: boolean;
  sort: AdminPostSort;
  page: number;
  pageSize: number;
};

export type PublishedPostFilter = {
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
  }): Promise<PaginatedResult<PostListItemRecord>>;
  listForAdmin(params: AdminPostListParams): Promise<PaginatedResult<PostListItemRecord>>;
  countActive(): Promise<number>;
  listPublishedForSitemap(): Promise<Array<{ type: PostType; slug: string; updatedAt: Date; publishedAt: Date | null }>>;
  getBySlug(slug: string): Promise<PostRecord | null>;
  /** 僅供後台辨識已選精選，包含軟刪除項目。 */
  listFeaturedPostMetadata(ids: string[]): Promise<Array<Pick<PostRecord, "id" | "title" | "type" | "status" | "publishedAt" | "deletedAt">>>;
  getById(id: string): Promise<PostRecord | null>;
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
  }): Promise<{ id: string }>;
  update(
    id: string,
    data: {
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
    }
  ): Promise<{ id: string }>;
  softDelete(id: string): Promise<{ id: string }>;
  restore(id: string): Promise<{ id: string }>;

  /**
   * 原子地「快照當前文章版本 + 樂觀鎖更新文章」。
   * 於單一 transaction 內先寫入 version 快照，再以 `updatedAt === expectedUpdatedAt`
   * 為條件更新文章；條件不符（他人已更新）回 `conflict`，文章不存在回 `not-found`，
   * 兩者皆會 rollback 版本快照，避免版本歷史在並行更新／還原時遺失內容。
   */
  updateWithVersion(params: {
    id: string;
    expectedUpdatedAt: Date;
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
    };
  }): Promise<{ ok: true; id: string; updatedAt: Date } | { ok: false; reason: "conflict" | "not-found" }>;

  batchAction(params: { action: "publish" | "draft" | "delete"; postIds: string[] }): Promise<{
    count: number;
    results: Array<{ id: string; ok: boolean; error?: "not-applicable" | "failed" }>;
  }>;
  publishDueScheduled(now: Date): Promise<{ count: number; published: Array<{ id: string; slug: string; publishedAt: Date | null }> }>;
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
      createdAt: Date;
      updatedAt: Date;
    }>
  >;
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

export interface CategoryRepository {
  /** `visibleOnly`：排除隱藏分類，公開畫面使用。`withPublicPosts`：只列有該用途公開文章的分類。 */
  listActive(params?: { showInNav?: boolean; purpose?: CategoryPurpose; visibleOnly?: boolean; withPublicPosts?: boolean }): Promise<CategoryRecord[]>;
  listAll(): Promise<CategoryRecord[]>;
  countActive(): Promise<number>;
  getBySlug(slug: string): Promise<CategoryRecord | null>;
  create(data: { slug: string; name: string; showInNav?: boolean; purpose?: CategoryPurpose; navOrder?: number }): Promise<{ id: string }>;
  update(
    id: string,
    data: { slug: string; name: string; showInNav?: boolean; purpose?: CategoryPurpose; navOrder?: number; deletedAt?: Date | null },
    revision: RevisionContext
  ): Promise<{ id: string }>;
  softDelete(id: string): Promise<{ id: string }>;
  restore(id: string): Promise<{ id: string }>;
  countPostsByCategory(categoryId: string): Promise<number>;
  merge(sourceId: string, targetId: string, actorId: string | null): Promise<{ id: string; movedPosts: number }>;
  /** 撤銷使來源被刪除的那次合併；合併後調整過的文章保持現狀並計入 skippedPosts。 */
  undoMerge(sourceId: string): Promise<MergeUndoResult>;
}

export interface TagRepository {
  /** `professionalOnly`：只列有公開專業文章的標籤，文章總覽使用。 */
  listActive(params?: { professionalOnly?: boolean }): Promise<TagRecord[]>;
  listAll(): Promise<TagRecord[]>;
  countActive(): Promise<number>;
  findBySlugOrName(value: string): Promise<TagRecord[]>;
  create(data: { slug: string; name: string }): Promise<{ id: string }>;
  update(id: string, data: { slug: string; name: string; deletedAt?: Date | null }, revision: RevisionContext): Promise<{ id: string }>;
  softDelete(id: string): Promise<{ id: string }>;
  restore(id: string): Promise<{ id: string }>;
  merge(sourceId: string, targetId: string, actorId: string | null): Promise<{ id: string; movedPosts: number }>;
  /** 撤銷使來源被刪除的那次合併；合併後調整過的文章保持現狀並計入 skippedPosts。 */
  undoMerge(sourceId: string): Promise<MergeUndoResult>;
}
