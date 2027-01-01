import "server-only";
import { formatTaipeiDate } from "@/lib/format";
import { toPostTile, type PostTile } from "@/lib/frontend/post";
import {
  getHeaderNavigation, getPublishedPages, isUnpublishedPage, listSectionPosts, readFeaturedCase, readPageSwitches, withCover,
  type Article, type FeaturedCaseView,
} from "@/lib/server/storefront";
import { listPublicTools } from "@/lib/server/tools-page";
import type { PublicTool } from "@/modules/tools/client";
import { postsQueries, siteAppearanceQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { siteDisplayName } from "@/lib/utils/site-display-name";
import { lifePath, servicePath } from "@/lib/utils/url";
import {
  defaultArrangement, isBlankSection, type Homepage, type HomeSection, type HomeSectionKey, type LayoutBlockKey, type Placement,
} from "@/modules/site-appearance/client";
import { toServicesView } from "@/modules/site-pages/client";

/** 首頁資料只由這裡讀取，元件只接收結果。讀取失敗直接拋錯，不回退成空白首頁（ADR-0008）。 */

type Copy = { eyebrow: string; title: string; description: string; links: HomeSection["links"] };
export type V9Card = PostTile & { excerpt: string; date: string };
export type V9Service = { id: string; name: string; summary: string; href: string; image: Placement | null };
export type V9Block =
  | ({ key: "hero"; image: Placement | null } & Copy)
  | ({ key: "about"; image: Placement | null } & Copy)
  | ({ key: "content"; lead: V9Card[]; latest: V9Card[] } & Copy)
  | ({ key: "services"; items: V9Service[] } & Copy)
  | ({ key: "tools"; items: PublicTool[] } & Copy)
  | ({ key: "cases"; item: FeaturedCaseView } & Copy)
  | ({ key: "life"; image: Placement | null; posts: V9Card[] } & Copy);

const FEATURED_COUNT = 3;
const LATEST_COUNT = 4;
const HOME_SERVICES = 5;
const HOME_TOOLS = 3;
const CENTER = { x: 50, y: 50 };

const toCard = (post: Article): V9Card => ({
  ...toPostTile(post), excerpt: post.excerpt, date: formatTaipeiDate(post.publishedAt ?? post.createdAt),
});

/**
 * 精選維持三張：不可讀或未選的位置依序以候選文章補上，其餘位置不變；候選不足時縮短，不留空格。
 * 只在讀取時計算，不改寫 `postIds`，文章重新發布後自然回到原位。`rest` 是沒有用到的候選。
 */
export function fillFeatured<T extends { id: string }>(postIds: string[], readable: T[], candidates: T[]) {
  const byId = new Map(readable.map((post) => [post.id, post]));
  const rest = candidates.filter(({ id }) => !byId.has(id));
  const chosen = [...new Set(postIds)];
  const lead = Array.from({ length: FEATURED_COUNT }, (_, index) => byId.get(chosen[index]) ?? rest.shift()).filter((post) => post !== undefined);
  return { lead, rest };
}

/** 草稿缺少的部分沿用公開值，與發布時的規則相同。 */
async function readLayout(homepage?: Homepage) {
  const stored = await siteAppearanceQueries.getLayoutContent();
  const { V9 = defaultArrangement("V9") } = homepage?.arrangements ?? stored.arrangements;
  const placements = homepage?.placements ?? stored.placements;
  return {
    arrangement: V9,
    extras: homepage?.sectionExtras ?? stored.sectionExtras,
    placed: (key: string): Placement | null => (placements[key]?.image ? placements[key] : null),
  };
}

type Pages = Awaited<ReturnType<typeof getPublishedPages>>;

/** 沒有填網址的連結用區塊的預設去處；指向未發布頁面的不顯示。 */
const usableLinks = (links: HomeSection["links"], fallback: string, pages: Pages) => links
  .map((link) => ({ ...link, href: link.href || fallback }))
  .filter(({ href }) => href && !isUnpublishedPage(href, pages));

/** 公開的首頁編排與內容；homepage 只由草稿預覽傳入，取代公開值。 */
export async function getV9Home(homepage?: Homepage): Promise<{ siteName: string; blocks: V9Block[] }> {
  const [{ sections }, { arrangement, extras, placed }, settings, pages, { showCases }] = await Promise.all([
    homepage ?? siteAppearanceQueries.getHomepage(), readLayout(homepage), siteSettingsQueries.getDefault(),
    getPublishedPages(homepage), readPageSwitches(homepage),
  ]);
  const sectionOf = (key: HomeSectionKey) => sections.find((section) => section.key === key)!;
  const copyOf = ({ eyebrow, title, description, links }: Copy, fallback = ""): Copy =>
    ({ eyebrow, title, description, links: usableLinks(links, fallback, pages) });

  const picture = (key: "hero" | "about"): V9Block | null => {
    const section = sectionOf(key);
    if (isBlankSection(section)) return null;
    const { image, imageAlt } = section;
    return { key, ...copyOf(section), image: image ? { image, alt: imageAlt, focus: extras[key]?.focus ?? CENTER } : null };
  };

  const loaders: Record<LayoutBlockKey, () => V9Block | null | Promise<V9Block | null>> = {
    hero: () => picture("hero"),
    about: () => picture("about"),
    async tools() {
      const tools = await listPublicTools();
      const { toolIds = [], ...copy } = extras.tools ?? {};
      // 挑選的工具下架或刪除時略過，不補其他工具
      const chosen = toolIds.length
        ? toolIds.flatMap((id) => tools.find((tool) => tool.id === id) ?? [])
        : tools.toSorted((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0)).slice(0, HOME_TOOLS);
      if (!chosen.length) return null;
      const { links, ...head } = { eyebrow: "", title: "", description: "", links: [], ...copy };
      return {
        key: "tools", ...copyOf({ ...head, links: links.length ? links : [{ label: "全部工具", href: "" }] }, "/tools"),
        items: chosen,
      };
    },

    async content() {
      const section = sectionOf("featured");
      const readable = await postsQueries.listPublishedPostsByIds([...new Set(section.postIds)]);
      const latestCount = arrangement.options.showLatest ? LATEST_COUNT : 0;
      const take = FEATURED_COUNT - readable.length + latestCount;
      const candidates = take > 0
        ? await postsQueries.listPublishedPosts({ purpose: "PROFESSIONAL", excludeIds: readable.map(({ id }) => id), take })
        : [];
      const { lead, rest } = fillFeatured(section.postIds, readable, candidates);
      if (!lead.length) return null;
      return {
        key: "content", ...copyOf(section, "/blog"),
        lead: lead.map((post) => toCard(withCover(post, section.coverOverrides))), latest: rest.slice(0, latestCount).map(toCard),
      };
    },

    async services() {
      const page = await sitePagesQueries.getServices();
      if (!page.published) return null;
      const { services } = toServicesView(page);
      const { serviceIds = [], ...copy } = extras.services ?? {};
      const chosen = serviceIds.length
        ? serviceIds.flatMap((id) => services.find((service) => service.id === id) ?? [])
        : services.slice(0, HOME_SERVICES);
      if (!chosen.length) return null;
      return {
        key: "services", ...copyOf({ eyebrow: "", title: "", description: "", links: [], ...copy }, "/services"),
        items: chosen.map(({ id, name, summary }) => ({ id, name, summary, href: servicePath(id), image: placed(`service:${id}`) })),
      };
    },

    async cases() {
      const section = sectionOf("cases");
      const item = await readFeaturedCase(section.caseId, showCases);
      return item && { key: "cases", ...copyOf(section, "/cases"), item };
    },

    async life() {
      const section = sectionOf("life");
      const posts = await listSectionPosts(section);
      return posts.length ? { key: "life", ...copyOf(section, lifePath()), image: placed("life"), posts: posts.map(toCard) } : null;
    },
  };

  const blocks = await Promise.all(arrangement.blocks.filter(({ enabled }) => enabled).map(({ key }) => loaders[key]()));
  return { siteName: siteDisplayName(settings?.siteName), blocks: blocks.filter((block) => block !== null) };
}

/** 頁尾與每頁底部的合作區塊；標題空白時沒有合作區塊。 */
export async function getV9Shell(homepage?: Homepage) {
  const [{ siteName, navItems }, { extras, placed }, settings, switches] = await Promise.all([
    getHeaderNavigation(homepage), readLayout(homepage), siteSettingsQueries.getDefault(), readPageSwitches(homepage),
  ]);
  const { cta } = extras;
  const pages = await getPublishedPages(homepage, cta?.links.some(({ href }) => href === "/tools") ?? false);
  return {
    settings, siteName, navItems, switches,
    cta: cta?.title.trim() ? { ...cta, links: usableLinks(cta.links, "/contact", pages), image: placed("cta") } : null,
  };
}

export type V9Cta = NonNullable<Awaited<ReturnType<typeof getV9Shell>>["cta"]>;
