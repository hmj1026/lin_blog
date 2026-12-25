import "server-only";
import { toPostTile, type PostTile } from "@/lib/frontend/post";
import { siteDisplayName } from "@/lib/utils/site-display-name";
import { postsQueries, siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { getPublishedPages, isUnpublishedPage } from "@/lib/server/published-pages";
import { lifePath, publicCategoryPath } from "@/lib/utils/url";
import type { HomeSection, Homepage } from "@/modules/site-appearance/client";

export type HomeSectionView = HomeSection & { posts: PostTile[]; topics: HomeSection["links"] };

/** 讀取一個區塊要顯示的文章、分類與可用的連結。 */
async function loadSection(section: HomeSection, pages: Awaited<ReturnType<typeof getPublishedPages>>): Promise<HomeSectionView> {
  const { key, categoryIds } = section;
  const purpose = key === "life" ? "LIFE" : "PROFESSIONAL";
  const [posts, categories] = await Promise.all([
    key === "featured" ? postsQueries.listPublishedPostsByIds(section.postIds)
      : key === "latest" || key === "life" ? postsQueries.listPublishedPosts({ purpose, categoryIds, take: section.count })
      : [],
    key === "topics" || key === "life" ? postsQueries.listActiveCategories({ purpose }) : [],
  ]);
  const chosen = categoryIds.length ? categoryIds.flatMap((id) => categories.find((category) => category.id === id) ?? []) : categories;
  const topics = chosen.map((category) => ({ label: category.name, href: publicCategoryPath(category) }));
  const defaultHref = key === "latest" ? "/blog" : key === "life" ? lifePath() : "";

  return {
    ...section,
    posts: posts.map(toPostTile),
    topics,
    links: section.links
      .map((link) => ({ ...link, href: link.href || defaultHref }))
      .filter((link) => link.href && !isUnpublishedPage(link.href, pages)),
  };
}

function hasContent({ key, posts, topics, eyebrow, title, description, image }: HomeSectionView) {
  if (key === "hero" || key === "about") return Boolean(eyebrow || title || description || image);
  return key === "topics" ? topics.length > 0 : posts.length > 0;
}

/**
 * 編輯風首頁的資料。讀取失敗直接拋錯，避免空白首頁被快取成正常結果（ADR-0008）。
 * 只有草稿預覽會傳入 homepage；公開頁一律讀取公開內容。
 */
export async function getEditorialHome(homepage?: Homepage) {
  const [{ sections }, settings, pages] = await Promise.all([
    homepage ?? siteAppearanceQueries.getHomepage(),
    siteSettingsQueries.getDefault(),
    getPublishedPages(),
  ]);
  const loaded = await Promise.all(sections.filter((section) => section.enabled).map((section) => loadSection(section, pages)));
  return { siteName: siteDisplayName(settings?.siteName), sections: loaded.filter(hasContent) };
}
