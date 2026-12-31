import type { CategoryPurpose, PostType } from "@/modules/posts";
import type { CaseMetric } from "@/modules/posts/client";
import type { DraftMeta } from "../use-draft";

export type PostStatus = "DRAFT" | "PUBLISHED" | "SCHEDULED";

export type CategoryOption = { purpose?: CategoryPurpose; id: string; name: string };
export type TagOption = { id: string; name: string };

export type PostFormData = {
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  coverImage: string | null;
  coverImageAlt?: string | null;
  readingTime: string | null;
  featured: boolean;
  allowRawHtml: boolean;
  showRawHtmlToc?: boolean;
  type: PostType;
  status: PostStatus;
  publishedAt: string | null;
  categoryIds: string[];
  tagIds: string[];
  // SEO 欄位
  seoTitle: string | null;
  seoDescription: string | null;
  ogImage: string | null;
  // 樂觀鎖 token（ISO 字串）：載入文章時的 updatedAt，儲存時回傳供衝突偵測。edit 模式才有。
  updatedAt?: string | null;
  // 實戰案例欄位
  industryId?: string | null;
  metrics?: CaseMetric[];
  /** 儲存的指標中無法讀取的項目數；大於 0 時儲存不覆寫指標。 */
  unreadableMetrics?: number;
  brandName?: string | null;
  brandPublic?: boolean;
  casePeriod?: string | null;
  caseCoverImage?: string | null;
  caseCoverImageAlt?: string | null;
};

/** 目前公開中的文章；表單改存成未發布的變更，發布後訪客才看得到。 */
export type LivePost = {
  slug: string;
  type: PostType;
  /** 載入時的公開版本號。 */
  publicRevision: number;
  draft: DraftMeta | null;
  /** 公開版本的案例資料，還原版本前用來說明哪些項目會改為不公開。 */
  disclosure: { metrics: CaseMetric[]; casePeriod: string | null; brandName: string | null; brandPublic: boolean };
};

export type ApiResponse<T> = { success: true; data: T } | { success: false; message?: string; code?: string; data?: null };
