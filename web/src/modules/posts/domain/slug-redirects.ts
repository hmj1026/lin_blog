import { logger } from "@/lib/logger";
import { contentPath, lifePath, publicCategoryPath, tagPath } from "@/lib/utils/url";
import { isVisibleCategory, type CategoryPurpose } from "./category-purpose";
import type { PostType } from "./post-type";

export type SlugResource = "POST" | "CATEGORY" | "TAG";

/** 組成對照表所需的資料；讀取端負責只回傳可公開的文章。 */
export type SlugRedirectSources = {
  history: Array<{ resourceType: SlugResource; slug: string; resourceId: string }>;
  /** 舊代稱指向、且目前可公開的文章。 */
  posts: Array<{ id: string; slug: string; type: PostType }>;
  /** 使用中（未刪除）的分類與標籤。 */
  categories: Array<{ id: string; slug: string; name: string; purpose: CategoryPurpose }>;
  tags: Array<{ id: string; slug: string; name: string }>;
  /** 舊代稱中，目前仍有未刪除文章使用的代稱（含草稿）。 */
  livePostSlugs: string[];
};

type Section = "post" | "category" | "life" | "tag" | "blog";
/** 舊值對應目的網址；blog 以 `/blog?category=` 的值為鍵。 */
export type SlugRedirects = Record<Section, ReadonlyMap<string, string>>;

/**
 * 依舊代稱紀錄組成轉址對照表。
 *
 * 目前使用中的代稱優先；目的項目不可公開時不列入，避免透露目前代稱。
 */
export function buildSlugRedirects({ history, posts, categories, tags, livePostSlugs }: SlugRedirectSources): SlugRedirects {
  const table: Record<Section, Map<string, string>> = { post: new Map(), category: new Map(), life: new Map(), tag: new Map(), blog: new Map() };
  const postById = new Map(posts.map((post) => [post.id, post]));
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const tagById = new Map(tags.map((tag) => [tag.id, tag]));
  const usedPostSlugs = new Set(livePostSlugs);
  const usedCategorySlugs = new Set(categories.map(({ slug }) => slug));
  const usedCategoryNames = new Set(categories.map(({ name }) => name));
  // 標籤頁與文章總覽接受名稱開啟，名稱同樣算使用中
  const usedTagKeys = new Set(tags.flatMap(({ slug, name }) => [slug, name]));

  for (const { resourceType, slug, resourceId } of history) {
    if (resourceType === "POST") {
      const post = postById.get(resourceId);
      if (post && !usedPostSlugs.has(slug)) table.post.set(slug, contentPath(post.slug, post.type));
    } else if (resourceType === "TAG") {
      const tag = tagById.get(resourceId);
      if (tag && !usedTagKeys.has(slug)) table.tag.set(slug, tagPath(tag.slug));
    } else {
      const category = categoryById.get(resourceId);
      if (!category || !isVisibleCategory(category) || usedCategorySlugs.has(slug)) continue;
      const destination = publicCategoryPath(category);
      table.category.set(slug, destination);
      table.life.set(slug, destination);
      if (!usedCategoryNames.has(slug)) {
        table.blog.set(slug, category.purpose === "LIFE" ? destination : `/blog?category=${encodeURIComponent(category.slug)}`);
      }
    }
  }
  addLifeListings(table, categories);
  return table;
}

/** 生活分類只有 `/life/<分類>` 一個網址；`/blog` 也接受名稱，但其他分類的代稱與名稱優先。 */
function addLifeListings(table: Record<"category" | "blog", Map<string, string>>, categories: SlugRedirectSources["categories"]) {
  const others = categories.filter((category) => category.purpose !== "LIFE");
  const taken = new Set([...categories.map(({ slug }) => slug), ...others.map(({ name }) => name)]);
  for (const { slug, name, purpose } of categories) {
    if (purpose !== "LIFE") continue;
    table.category.set(slug, lifePath(slug));
    table.blog.set(slug, lifePath(slug));
    if (!taken.has(name)) table.blog.set(name, lifePath(slug));
  }
}

const SEGMENT_SECTIONS: Record<string, Section> = { blog: "post", cases: "post", category: "category", life: "life", tag: "tag" };

/** 網址中可能需要轉址的部分；其他路徑不需讀取對照表。 */
export function toRedirectLookup(pathname: string, searchParams: URLSearchParams): { section: Section; key: string } | null {
  if (pathname === "/blog") {
    const key = searchParams.get("category");
    return key ? { section: "blog", key } : null;
  }
  const match = /^\/([^/]+)\/([^/]+)$/.exec(pathname);
  const section = match && SEGMENT_SECTIONS[match[1]];
  if (!match || !section) return null;
  try {
    return { section, key: decodeURIComponent(match[2]) };
  } catch (error) {
    // 編碼不正確的網址交給頁面回應
    logger.warn("slug_redirect.decode_failed", { code: error instanceof Error ? error.name : "UNKNOWN" });
    return null;
  }
}

/** 查出目的路徑與查詢字串；原本的查詢參數保留，`/blog` 的分類參數由目的網址取代。 */
export function resolveSlugRedirect(table: SlugRedirects, lookup: { section: Section; key: string }, searchParams: URLSearchParams): string | null {
  const destination = table[lookup.section].get(lookup.key);
  if (!destination) return null;
  const [pathname, search] = destination.split("?");
  const query = new URLSearchParams(search);
  for (const [name, value] of searchParams) {
    if (lookup.section !== "blog" || name !== "category") query.append(name, value);
  }
  return query.size ? `${pathname}?${query}` : pathname;
}
