import "server-only";
import { postsQueries, siteAppearanceQueries } from "@/lib/server-queries";
import { categoryPath, lifePath } from "@/lib/utils/url";
import { HOME_SECTION_LABELS } from "@/modules/site-appearance/client";

/** 首頁中指定了這個分類、或連結指向它的區塊名稱（含停用的區塊）。 */
export async function findHomepageReferences(categoryId: string): Promise<string[]> {
  const [{ sections }, categories] = await Promise.all([siteAppearanceQueries.getHomepage(), postsQueries.listAllCategories()]);
  const category = categories.find(({ id }) => id === categoryId);
  const pointsHere = (href: string) => {
    if (!category) return false;
    if (href === categoryPath(category.slug) || href === lifePath(category.slug)) return true;
    // 文章總覽的分類篩選接受代稱或名稱
    const filter = href.startsWith("/blog?") ? new URLSearchParams(href.slice("/blog?".length)).get("category") : null;
    return filter === category.slug || filter === category.name;
  };
  return sections
    .filter(({ categoryIds, links }) => categoryIds.includes(categoryId) || links.some(({ href }) => pointsHere(href)))
    .map(({ key }) => HOME_SECTION_LABELS[key]);
}
