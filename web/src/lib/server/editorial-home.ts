import "server-only";
import { toPostTile, type PostTile } from "@/lib/frontend/post";
import { siteDisplayName } from "@/lib/utils/site-display-name";
import { postsQueries, siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { getPublishedPages, isUnpublishedPage } from "@/lib/server/published-pages";
import { readFeaturedCase, type FeaturedCaseView } from "@/lib/server/featured-case";
import { lifePath, publicCategoryPath } from "@/lib/utils/url";
import type { HomeSection, Homepage } from "@/modules/site-appearance/client";

export type HomeSectionView = HomeSection & {
  posts: PostTile[]; topics: HomeSection["links"];
  /** 只有精選案例區塊會填。 */
  featuredCase?: FeaturedCaseView | null;
};

type Article = Awaited<ReturnType<typeof postsQueries.listPublishedPostsByIds>>[number];

/** 精選改用首頁專用封面；只影響首頁卡片，文章本身不變。 */
function withCover(post: Article, covers: HomeSection["coverOverrides"]): Article {
  const cover = covers.find((item) => item.postId === post.id);
  return cover ? { ...post, coverImage: cover.image, coverImageAlt: cover.imageAlt } : post;
}

/** 最新文章與生活靈感區塊實際列出的文章。首頁健康提醒也以此判斷，兩邊條件一致。 */
export function listSectionPosts(section: HomeSection, featured: Article[] = []) {
  const { key, categoryIds } = section;
  const excludeIds = key === "latest" && section.excludeFeatured && featured.length
    ? featured.map((post) => post.id) : undefined;
  return postsQueries.listPublishedPosts({
    purpose: key === "life" ? "LIFE" : "PROFESSIONAL", categoryIds, excludeIds, take: section.count,
  });
}

/** 讀取一個區塊要顯示的文章、分類與可用的連結。featured 是目前顯示中的精選。 */
async function loadSection(
  section: HomeSection, pages: Awaited<ReturnType<typeof getPublishedPages>>, featured: Article[], showCases: boolean,
): Promise<HomeSectionView> {
  const { key, categoryIds } = section;
  const purpose = key === "life" ? "LIFE" : "PROFESSIONAL";
  const [posts, categories] = await Promise.all([
    key === "featured" ? featured.map((post) => withCover(post, section.coverOverrides))
      : key === "latest" || key === "life" ? listSectionPosts(section, featured) : [],
    key === "topics" || key === "life"
      ? postsQueries.listActiveCategories({ purpose, ...(key === "topics" && { withPublicPosts: true }) })
      : [],
  ]);
  const chosen = categoryIds.length ? categoryIds.flatMap((id) => categories.find((category) => category.id === id) ?? []) : categories;
  const topics = chosen.map((category) => ({ label: category.name, href: publicCategoryPath(category) }));
  const defaultHref = key === "latest" ? "/blog" : key === "life" ? lifePath() : key === "cases" ? "/cases" : "";

  return {
    ...section,
    featuredCase: key === "cases" ? await readFeaturedCase(section.caseId, showCases) : null,
    posts: posts.map(toPostTile),
    topics,
    links: section.links
      .map((link) => ({ ...link, href: link.href || defaultHref }))
      .filter((link) => link.href && !isUnpublishedPage(link.href, pages)),
  };
}

/** 只有顯示中的精選區才讀取；最新文章依此排除。 */
export async function loadFeatured(sections: HomeSection[]) {
  const section = sections.find((item) => item.key === "featured");
  return section ? postsQueries.listPublishedPostsByIds(section.postIds) : [];
}

/** 只有貼紙的區塊視為沒有內容：貼紙只是裝飾。 */
function hasContent({ key, posts, topics, eyebrow, title, description, image, featuredCase }: HomeSectionView) {
  if (key === "cases") return Boolean(featuredCase);
  if (key === "hero" || key === "about") return Boolean(eyebrow || title || description || image);
  return key === "topics" ? topics.length > 0 : posts.length > 0;
}

/**
 * 共用首頁設定的版型（編輯風、筆記風）的首頁資料。讀取失敗直接拋錯，避免空白首頁被快取成正常結果（ADR-0008）。
 * 只有草稿預覽會傳入 homepage；公開頁一律讀取公開內容。
 */
export async function getEditorialHome(homepage?: Homepage) {
  const [{ sections }, settings, pages] = await Promise.all([
    homepage ?? siteAppearanceQueries.getHomepage(),
    siteSettingsQueries.getDefault(),
    getPublishedPages(),
  ]);
  const enabled = sections.filter((section) => section.enabled);
  const featured = await loadFeatured(enabled);
  const showCases = settings?.showCases ?? true;
  const loaded = await Promise.all(enabled.map((section) => loadSection(section, pages, featured, showCases)));
  return { siteName: siteDisplayName(settings?.siteName), sections: loaded.filter(hasContent) };
}
