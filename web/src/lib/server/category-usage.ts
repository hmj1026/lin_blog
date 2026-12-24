import "server-only";
import { postsQueries, siteAppearanceQueries } from "@/lib/server-queries";
import { categoryPath, lifePath } from "@/lib/utils/url";
import { HOME_SECTION_LABELS } from "@/modules/site-appearance/client";

/** 首頁中指定了這個分類、或連結指向它的區塊名稱（含停用的區塊）。 */
export async function findHomepageReferences(categoryId: string): Promise<string[]> {
  const [{ sections }, categories] = await Promise.all([siteAppearanceQueries.getHomepage(), postsQueries.listAllCategories()]);
  const slug = categories.find(({ id }) => id === categoryId)?.slug;
  const paths: string[] = slug ? [categoryPath(slug), lifePath(slug)] : [];
  return sections
    .filter(({ categoryIds, links }) => categoryIds.includes(categoryId) || links.some(({ href }) => paths.includes(href)))
    .map(({ key }) => HOME_SECTION_LABELS[key]);
}
