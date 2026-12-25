import { publicAuthor } from "./site-identity";
import { contentPath } from "@/lib/utils/url";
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
  heroAlt: string;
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

function formatDate(value: Date | null | undefined) {
  if (!value) return "";
  return new Date(value).toISOString().slice(0, 10);
}

/** 沒有封面時顯示的是預設圖，不套用封面的文字。 */
export function coverAltText(post: { coverImage: string | null; coverImageAlt?: string | null }) {
  return post.coverImage ? post.coverImageAlt?.trim() ?? "" : "";
}

export function toFrontendPost(post: PostWithRelations, settings?: Parameters<typeof publicAuthor>[0]): FrontendPost {
  const tags = Array.from(new Set(post.tags.map((tag) => tag.name)));
  const category = post.categories.find(isVisibleCategory)?.name ?? "未分類";
  const hero = post.coverImage ?? "/images/hero-community.svg";

  return {
    type: post.type,
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    category,
    tags,
    date: formatDate(post.publishedAt ?? post.createdAt),
    readingTime: post.readingTime ?? "",
    author: publicAuthor(settings),
    hero,
    heroAlt: coverAltText(post) || post.title,
    featured: post.featured,
    allowRawHtml: post.allowRawHtml ?? false,
    showRawHtmlToc: post.showRawHtmlToc ?? false,
    content: post.content ?? "",
    seo: {
      title: post.seoTitle || post.title,
      description: post.seoDescription || post.excerpt,
      ogImage: post.ogImage || post.coverImage || null,
    },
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
