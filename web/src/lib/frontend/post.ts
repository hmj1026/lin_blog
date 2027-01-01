import type { MobileImage } from "@/lib/media/image-widths";
import { resolveSearchSharing } from "./search-sharing";
import type { PublicCaseInfo } from "@/modules/posts/domain/case-study";
import { publicAuthor } from "./site-identity";
import { contentPath } from "@/lib/utils/url";
import { formatTaipeiDate } from "@/lib/format";
import type { PostRecord } from "@/modules/posts/application/ports";
import { isVisibleCategory, type CategoryPurpose } from "@/modules/posts/domain/category-purpose";

export type PostWithRelations = {
  type: PostRecord["type"];
  slug: string;
  title: string;
  excerpt: string;
  coverImage: string | null;
  coverImageAlt?: string | null;
  content?: string;
  seoTitle: string | null;
  seoDescription: string | null;
  ogImage: string | null;
  readingTime: string | null;
  featured: boolean;
  allowRawHtml?: boolean;
  showRawHtmlToc?: boolean;
  publishedAt: Date | null;
  createdAt: Date;
  categories: Array<{ name: string; purpose?: CategoryPurpose }>;
  tags: Array<{ name: string }>;
  author: { name: string | null } | null;
  caseInfo?: PublicCaseInfo | null;
};

export type FrontendPost = {
  type: PostRecord["type"];
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  tags: string[];
  date: string;
  readingTime: string;
  author: { name: string; avatar?: string | null; title?: string | null; initials?: string | null; tone?: "amber" | "teal" | "blue" | "rose" | null };
  hero: string;
  /** 案例封面取自帶手機版的內文圖時才有。 */
  heroMobile?: MobileImage;
  heroAlt: string;
  /** 案例沒有任何圖片時為 false，畫面不留圖框；文章沒有封面時顯示預設圖。 */
  showHero: boolean;
  featured?: boolean;
  allowRawHtml: boolean;
  showRawHtmlToc: boolean;
  content: string;
  seo: {
    title: string;
    description: string;
    ogImage: string | null;
  };
};

/** 沒有封面時的預設圖，與封面規格相同為 1:1。 */
export const DEFAULT_COVER = "/images/default-cover.svg";

/** 沒有封面時顯示的是預設圖，不套用封面的文字。 */
export function coverAltText(post: { coverImage: string | null; coverImageAlt?: string | null }) {
  return post.coverImage ? post.coverImageAlt?.trim() ?? "" : "";
}

export function toFrontendPost(post: PostWithRelations, settings?: Parameters<typeof publicAuthor>[0]): FrontendPost {
  const tags = Array.from(new Set(post.tags.map((tag) => tag.name)));
  const category = post.categories.find(isVisibleCategory)?.name ?? "未分類";
  // 案例封面的順序在讀取時決定，見 `resolveCaseCover`
  const cover: { image: string; alt: string; mobile?: MobileImage } | null = post.type === "CASE" && post.caseInfo ? post.caseInfo.cover
    : post.coverImage ? { image: post.coverImage, alt: coverAltText(post) } : null;

  return {
    type: post.type,
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    category,
    tags,
    date: formatTaipeiDate(post.publishedAt ?? post.createdAt),
    readingTime: post.readingTime ?? "",
    author: publicAuthor(settings),
    hero: cover?.image ?? DEFAULT_COVER,
    ...(cover?.mobile && { heroMobile: cover.mobile }),
    heroAlt: cover?.alt || post.title,
    showHero: post.type !== "CASE" || cover !== null,
    featured: post.featured,
    allowRawHtml: post.allowRawHtml ?? false,
    showRawHtmlToc: post.showRawHtmlToc ?? false,
    content: post.content ?? "",
    seo: resolveSearchSharing({ ...post, coverImage: cover?.image ?? null }),
  };
}

/** 編輯風首頁的文章卡片；沒有分類或封面時為 null，由畫面決定如何留白。 */
export type PostTile = {
  href: string; title: string; category: string | null; image: string | null;
  /** 留空時圖片視為裝飾：同一連結內已有標題。 */
  imageAlt?: string;
};

export function toPostTile(post: Pick<PostWithRelations, "slug" | "type" | "title" | "categories" | "coverImage" | "coverImageAlt">): PostTile {
  return {
    href: contentPath(post.slug, post.type),
    title: post.title,
    category: post.categories.find(isVisibleCategory)?.name ?? null,
    image: post.coverImage,
    imageAlt: coverAltText(post) || undefined,
  };
}

export type PostByIdResponse = {
  id: string;
  type: PostRecord["type"];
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
  status: PostRecord["status"];
  publishedAt: Date | null;
  seoTitle: string | null;
  seoDescription: string | null;
  ogImage: string | null;
  createdAt: Date;
  updatedAt: Date;
  categories: Array<{ id: string; slug: string; name: string }>;
  tags: Array<{ id: string; slug: string; name: string }>;
};

export function toPostByIdResponse(post: PostRecord): PostByIdResponse {
  return {
    id: post.id,
    type: post.type,
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    content: post.content,
    coverImage: post.coverImage,
    coverImageAlt: post.coverImageAlt,
    readingTime: post.readingTime,
    featured: post.featured,
    allowRawHtml: post.allowRawHtml,
    showRawHtmlToc: post.showRawHtmlToc ?? false,
    status: post.status,
    publishedAt: post.publishedAt,
    seoTitle: post.seoTitle,
    seoDescription: post.seoDescription,
    ogImage: post.ogImage,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    categories: post.categories.map((c) => ({ id: c.id, slug: c.slug, name: c.name })),
    tags: post.tags.map((t) => ({ id: t.id, slug: t.slug, name: t.name })),
  };
}
