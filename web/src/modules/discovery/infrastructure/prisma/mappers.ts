import { isVisibleCategory, readContentCovers, resolveCaseCover, type CategoryPurpose, type PostType } from "@/modules/posts";
import type { PostSourceRecord } from "../../application/ports";

/**
 * Prisma 文章查詢結果的最小欄位形狀（`select` 對應）。
 */
export type PrismaPostSourceRow = {
  id: string;
  type: PostType;
  slug: string;
  title: string;
  excerpt: string;
  coverImage: string | null;
  coverImageAlt: string | null;
  caseCoverImage?: string | null;
  caseCoverImageAlt?: string | null;
  publishedAt: Date | null;
  categories: { name: string; deletedAt: Date | null; purpose?: CategoryPurpose }[];
};

/**
 * 將 Prisma 查詢列映射為 discovery application 層的 `PostSourceRecord`。
 *
 * category 採與 `toFrontendPost`（`src/lib/frontend/post.ts`）一致的慣例：
 * 取第一個未刪除的分類名稱；沒有可用分類時回傳 `null`（discovery DTO
 * 允許 `category: string | null`，不像前台頁面需要「未分類」文案）。
 */
export function toPostSourceRecord(row: PrismaPostSourceRow): PostSourceRecord {
  const category = row.categories.find((c) => c.deletedAt === null && isVisibleCategory(c))?.name ?? null;

  const cover = row.type === "CASE" ? resolveCaseCover(row) : null;

  return {
    id: row.id,
    type: row.type,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    coverImage: cover?.image ?? row.coverImage,
    coverImageAlt: cover ? cover.alt || null : row.coverImageAlt,
    ...(cover?.mobile && { coverImageMobile: cover.mobile }),
    publishedAt: row.publishedAt,
    category,
  };
}

/** 沒有封面的案例另外讀內文第一張圖，與案例列表相同。 */
export async function toPostSourceRecords(rows: PrismaPostSourceRow[]): Promise<PostSourceRecord[]> {
  const records = rows.map(toPostSourceRecord);
  const covers = await readContentCovers(records.filter(({ type, coverImage }) => type === "CASE" && !coverImage).map(({ id }) => id));
  return records.map((record) => {
    const cover = covers.get(record.id);
    return cover
      ? { ...record, coverImage: cover.image, coverImageAlt: cover.alt || null, ...(cover.mobile && { coverImageMobile: cover.mobile }) }
      : record;
  });
}

/**
 * 共用的 Prisma `select`：只取公開探索所需的最小欄位，刻意不含
 * `content`、`status`、`deletedAt` 等欄位，避免經由型別推斷不慎外洩。
 */
export const postSourceSelect = {
  id: true,
  type: true,
  slug: true,
  title: true,
  excerpt: true,
  coverImage: true,
  coverImageAlt: true,
  caseCoverImage: true,
  caseCoverImageAlt: true,
  publishedAt: true,
  categories: {
    select: { name: true, deletedAt: true, purpose: true },
  },
} as const;
