import "server-only";
import type { MobileImage } from "@/lib/media/image-widths";
import { cache } from "react";
import { toPostTile, type PostTile } from "@/lib/frontend/post";
import { getPreviewLayout } from "@/lib/server/draft-preview";
import { hasPublishedTools } from "@/lib/server/tools-page";
import { inquiryQueries, postsQueries, siteAppearanceQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { siteDisplayName } from "@/lib/utils/site-display-name";
import { casePath, categoryPath, lifePath, publicCategoryPath } from "@/lib/utils/url";
import { isReadablePost } from "@/modules/posts";
import { UNCATEGORIZED_CATEGORY, type PublicCaseInfo } from "@/modules/posts/client";
import { describeFeaturedCaseIneligibility, isEligibleFeaturedCase } from "@/modules/site-appearance";
import {
  applyV9Switches, HOME_SECTION_LABELS, NAV_ITEM_PATHS, resolvePageSwitches, SECTION_EXTRA_LABELS, SITE_LAYOUT_REGISTRY, type Homepage, type HomeSection, type NavItemKey, type PageSwitches,
} from "@/modules/site-appearance/client";
import { toServicesView, type ServicesPage } from "@/modules/site-pages/client";

/**
 * 這次請求要顯示的版型：管理者的預覽優先，其餘使用目前啟用的版型。
 *
 * 讀取失敗直接拋錯，不回退成預設版型：回退結果會被快取成正常頁面（ADR-0008）。
 */
export const getActiveLayout = cache(async () => {
  const preview = await getPreviewLayout();
  return preview
    ? { layout: preview, previewing: true }
    : { layout: await siteAppearanceQueries.getLayout(), previewing: false };
});

/** 目前要套用的頁面開關；草稿預覽以草稿的值取代公開的值。 */
export async function readPageSwitches(homepage?: Homepage): Promise<PageSwitches> {
  return resolvePageSwitches(await siteSettingsQueries.getDefault(), homepage);
}

/** 頁面開關以外，決定頁面能否開啟的狀態。 */
const readPageStates = cache(async () => {
  const [settings, cases, collaboration, services] = await Promise.all([
    siteSettingsQueries.getDefault(),
    postsQueries.listPublishedPostsPaginated({ page: 1, pageSize: 1, type: "CASE" }),
    sitePagesQueries.getCollaboration(),
    sitePagesQueries.getServices(),
  ]);
  return {
    hasCases: cases.pagination.total > 0,
    collaboration: collaboration.published, services: services.published, contact: settings?.showContact ?? false,
  };
});

/**
 * 導覽可以指向的頁面。`blog` 為 false 只表示不列入導覽，文章總覽本身永遠可以開啟。
 * homepage 只由草稿預覽傳入。呼叫端用不到工具箱時傳 `askTools: false`，不查詢工具。
 */
export async function getPublishedPages(homepage?: Homepage, askTools = true): Promise<Record<NavItemKey, boolean>> {
  const [{ hasCases, ...pages }, switches, tools] = await Promise.all([
    readPageStates(), readPageSwitches(homepage), askTools && hasPublishedTools(),
  ]);
  return { blog: switches.showBlogLink, about: switches.showAbout, cases: switches.showCases && hasCases, tools, ...pages };
}

/** 連結是否指向尚未發布、會回應 404 的內建頁面。 */
export function isUnpublishedPage(href: string, pages: Record<NavItemKey, boolean>) {
  return Object.entries(NAV_ITEM_PATHS).some(([key, path]) => key !== "blog" && path === href && !pages[key as NavItemKey]);
}

/**
 * 使用共用首頁設定的版型的頁首資料。輸出會進共用快取：不讀取登入狀態，讀取失敗直接拋錯。
 * homepage 只由草稿預覽傳入。
 */
export async function getHeaderNavigation(homepage?: Homepage) {
  const content = Promise.resolve(homepage ?? siteAppearanceQueries.getHomepage());
  const [settings, { navItems }, pages] = await Promise.all([
    siteSettingsQueries.getDefault(),
    content,
    content.then(({ navItems }) => getPublishedPages(homepage, navItems.some(({ key, enabled }) => key === "tools" && enabled))),
  ]);
  const visible = navItems.filter(({ key, enabled }) => pages[key] && (enabled || key === "blog" || key === "about"));

  return {
    siteName: siteDisplayName(settings?.siteName),
    brandLogo: settings?.brandLogo,
    showSearch: resolvePageSwitches(settings, homepage).showSearchEntry,
    navItems: visible.map(({ key, label }) => ({ href: NAV_ITEM_PATHS[key], label })),
  };
}

export type FeaturedCaseView = {
  href: string; title: string; excerpt: string;
  /** 沒有封面時為 null，卡片只呈現文字。 */
  image: string | null; imageAlt: string;
  imageMobile?: MobileImage;
  /** 已過濾的公開案例資料。 */
  info: PublicCaseInfo | null;
};

/** 首頁或服務項目頁要顯示的一則案例；未指定、案例頁關閉、已下架或仍是範例時回傳 null，不改用其他案例。 */
export async function readFeaturedCase(caseId: string, showCases: boolean): Promise<FeaturedCaseView | null> {
  if (!caseId || !showCases) return null;
  const [post] = await postsQueries.listPublishedPosts({ ids: [caseId], type: "CASE" });
  if (!post || !isEligibleFeaturedCase(post, isReadablePost)) return null;
  return {
    href: casePath(post.slug), title: post.title, excerpt: post.excerpt,
    image: post.caseInfo?.cover?.image ?? null, imageMobile: post.caseInfo?.cover?.mobile, imageAlt: post.caseInfo?.cover?.alt ?? "", info: post.caseInfo ?? null,
  };
}

/** 首頁指定的精選案例；不論首頁區塊是否開啟。homepage 只由草稿預覽傳入。 */
export async function getHomeFeaturedCase(homepage?: Homepage) {
  const [{ sections }, { showCases }] = await Promise.all([homepage ?? siteAppearanceQueries.getHomepage(), readPageSwitches(homepage)]);
  return readFeaturedCase(sections.find(({ key }) => key === "cases")?.caseId ?? "", showCases);
}

/** 服務項目頁範本需要的資料；草稿預覽與公開頁共用，不含下架的服務。 */
export async function getServicesPageView(content: ServicesPage) {
  const [pages, { showCases }] = await Promise.all([getPublishedPages(), readPageSwitches()]);
  return {
    page: toServicesView(content),
    featuredCase: await readFeaturedCase(content.caseId, showCases),
    contactOpen: pages.contact && (await inquiryQueries.getFormAvailability()).types.some((type) => type.fieldGroup === "PROJECT"),
  };
}

/** 後台說明指定的案例為何不顯示；可以顯示時回傳 null。不帶案例標題，沒有文章權限的人也看得到。 */
export async function describeFeaturedCaseProblem(caseId: string): Promise<string | null> {
  if (!caseId) return null;
  const post = await postsQueries.getPostById(caseId);
  return describeFeaturedCaseIneligibility(post, isReadablePost);
}

export type HomeSectionView = HomeSection & {
  posts: PostTile[]; topics: HomeSection["links"];
  /** 只有精選案例區塊會填。 */
  featuredCase?: FeaturedCaseView | null;
};

export type Article = Awaited<ReturnType<typeof postsQueries.listPublishedPostsByIds>>[number];

/** 精選改用首頁專用封面；只影響首頁卡片，文章本身不變。 */
export function withCover(post: Article, covers: HomeSection["coverOverrides"]): Article {
  const cover = covers.find((item) => item.postId === post.id);
  return cover ? { ...post, coverImage: cover.image, coverImageAlt: cover.imageAlt } : post;
}

/** 最新文章與生活靈感區塊實際列出的文章。首頁提醒也以此判斷，兩邊條件一致。 */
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
async function loadFeatured(sections: HomeSection[]) {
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
  const [{ sections }, settings, pages, { showCases }] = await Promise.all([
    homepage ?? siteAppearanceQueries.getHomepage(),
    siteSettingsQueries.getDefault(),
    getPublishedPages(homepage),
    readPageSwitches(homepage),
  ]);
  const enabled = sections.filter((section) => section.enabled);
  const featured = await loadFeatured(enabled);
  const loaded = await Promise.all(enabled.map((section) => loadSection(section, pages, featured, showCases)));
  return { siteName: siteDisplayName(settings?.siteName), sections: loaded.filter(hasContent) };
}

const FEATURED_TARGET = 3;
/** 文章列表的「已發布＋未分類」篩選；與計數使用相同的未分類判斷。 */
const UNCATEGORIZED_HREF = `/admin/posts?status=PUBLISHED&category=${UNCATEGORIZED_CATEGORY}` as const;

export type HomepageNotice = {
  key: "featured" | "life" | "uncategorized" | "case";
  message: string;
  count: number;
  href: "/admin/appearance" | "/admin/appearance#navigation-switches" | "/admin/posts/new" | typeof UNCATEGORIZED_HREF;
  action: string;
};

export type HomepageHealth = {
  /** 啟用的版型不使用共用首頁設定：提醒只是切換前的準備。 */
  preparation: boolean;
  notices: HomepageNotice[];
};

type Can = { appearance: boolean; posts: boolean };

/** 關閉的區塊是刻意不顯示，不算缺少內容。 */
const shown = (sections: HomeSection[], key: HomeSection["key"]) => sections.find((section) => section.key === key && section.enabled);

/** V9 以最新文章補滿三篇，只在選定的文章下架時提醒；其他版型不補位，少於三篇就提醒。 */
async function checkFeatured(sections: HomeSection[], can: Can, fillsGaps: boolean): Promise<HomepageNotice | null> {
  const section = shown(sections, "featured");
  if (!can.appearance || !section) return null;
  if (fillsGaps) {
    const postIds = [...new Set(section.postIds)];
    const count = (await loadFeatured([{ ...section, postIds }])).length;
    return count === postIds.length ? null : {
      key: "featured", count, href: "/admin/appearance", action: "挑選精選文章",
      message: `編輯精選有 ${postIds.length - count} 篇原文章已下架，目前以最新文章補位`,
    };
  }
  const count = (await loadFeatured([section])).length;
  return count >= FEATURED_TARGET ? null : {
    key: "featured", count, href: "/admin/appearance", action: "挑選精選文章",
    message: `編輯精選目前顯示 ${count} 篇，少於 ${FEATURED_TARGET} 篇`,
  };
}

async function checkLife(sections: HomeSection[], can: Can): Promise<HomepageNotice | null> {
  const section = shown(sections, "life");
  if (!can.posts || !section) return null;
  if ((await listSectionPosts(section)).length > 0) return null;
  const scope = section.categoryIds.length ? "生活靈感指定的分類" : "生活靈感";
  return { key: "life", count: 0, href: "/admin/posts/new", action: "撰寫生活文章", message: `${scope}沒有已公開的生活文章（目前 0 篇）` };
}

async function checkUncategorized(can: Can): Promise<HomepageNotice | null> {
  if (!can.posts) return null;
  const count = await postsQueries.countPublishedUncategorized();
  return count === 0 ? null : {
    key: "uncategorized", count, href: UNCATEGORIZED_HREF, action: "到文章列表補上分類",
    message: `${count} 篇已發布文章未分類`,
  };
}

/** 案例頁關閉要改首頁設定的導覽開關，其他原因在首頁設定改選案例。 */
async function checkCase(sections: HomeSection[], showCases: boolean, can: Can): Promise<HomepageNotice | null> {
  const section = shown(sections, "cases");
  if (!can.appearance || !section) return null;
  if (await readFeaturedCase(section.caseId, showCases)) return null;
  const notice = { key: "case", count: 0 } as const;
  if (!showCases) {
    return { ...notice, href: "/admin/appearance#navigation-switches", action: "開啟案例頁", message: "案例頁已關閉，首頁沒有可公開的精選案例（目前 0 篇）" };
  }
  const reason = await describeFeaturedCaseProblem(section.caseId) ?? "尚未指定精選案例";
  return { ...notice, href: "/admin/appearance", action: "指定精選案例", message: `${reason}（目前 0 篇）` };
}

/**
 * 共用首頁會缺少內容的項目，條件與前台共用同一批讀取函式。
 * 只列目前使用者能處理的項目；完全沒有相關權限時回傳 null 且不查詢。
 */
export async function getHomepageHealth(permissions: string[]): Promise<HomepageHealth | null> {
  const can: Can = {
    appearance: permissions.includes("settings:manage") || permissions.includes("pages:draft"),
    posts: permissions.includes("posts:write"),
  };
  if (!can.appearance && !can.posts) return null;

  const [layout, homepage, { showCases }] = await Promise.all([
    siteAppearanceQueries.getLayout(),
    siteAppearanceQueries.getHomepage(),
    readPageSwitches(),
  ]);
  const isV9 = layout === "V9";
  const sections = isV9
    ? applyV9Switches(homepage.sections, (await siteAppearanceQueries.getLayoutContent()).arrangements.V9)
    : homepage.sections;
  const notices = await Promise.all([
    checkFeatured(sections, can, isV9),
    checkLife(sections, can),
    checkUncategorized(can),
    checkCase(sections, showCases, can),
  ]);
  return {
    preparation: !SITE_LAYOUT_REGISTRY[layout].usesHomepage,
    notices: notices.filter((notice) => notice !== null),
  };
}

/** 首頁中指定了這個分類、或連結指向它的區塊名稱（含停用的區塊）。 */
export async function findHomepageReferences(categoryId: string): Promise<string[]> {
  const [{ sections }, { sectionExtras }, categories] = await Promise.all([
    siteAppearanceQueries.getHomepage(), siteAppearanceQueries.getLayoutContent(), postsQueries.listAllCategories(),
  ]);
  const category = categories.find(({ id }) => id === categoryId);
  const pointsHere = (href: string) => {
    if (!category) return false;
    if (href === categoryPath(category.slug) || href === lifePath(category.slug)) return true;
    // 文章總覽的分類篩選接受代稱或名稱
    const filter = href.startsWith("/blog?") ? new URLSearchParams(href.slice("/blog?".length)).get("category") : null;
    return filter === category.slug || filter === category.name;
  };
  const fromSections = sections
    .filter(({ categoryIds, links }) => categoryIds.includes(categoryId) || links.some(({ href }) => pointsHere(href)))
    .map(({ key }) => HOME_SECTION_LABELS[key]);
  const fromExtras = Object.entries(sectionExtras)
    .filter(([, extra]) => "links" in extra && extra.links.some(({ href }) => pointsHere(href)))
    .map(([key]) => SECTION_EXTRA_LABELS[key as keyof typeof SECTION_EXTRA_LABELS]);
  return [...new Set([...fromSections, ...fromExtras])];
}

/** 沒有文章管理權限的人不應從精選清單得知未公開文章的標題。 */
export function hideUnreadableTitles<T extends { title: string; readable: boolean }>(posts: T[], canReadAll: boolean): T[] {
  return canReadAll ? posts : posts.map((post) => (post.readable ? post : { ...post, title: "未公開的文章" }));
}
