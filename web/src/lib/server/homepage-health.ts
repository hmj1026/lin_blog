import "server-only";
import { listSectionPosts, loadFeatured } from "@/lib/server/editorial-home";
import { describeFeaturedCaseProblem, readFeaturedCase } from "@/lib/server/featured-case";
import { postsQueries, siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { UNCATEGORIZED_CATEGORY } from "@/modules/posts/client";
import { SITE_LAYOUT_REGISTRY, type HomeSection } from "@/modules/site-appearance/client";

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

type Can = { appearance: boolean; posts: boolean; settings: boolean };

/** 關閉的區塊是刻意不顯示，不算缺少內容。 */
const shown = (sections: HomeSection[], key: HomeSection["key"]) => sections.find((section) => section.key === key && section.enabled);

async function checkFeatured(sections: HomeSection[], can: Can): Promise<HomepageNotice | null> {
  const section = shown(sections, "featured");
  if (!can.appearance || !section) return null;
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

/** 案例頁關閉要改導覽開關，其他原因在首頁設定改選案例。 */
async function checkCase(sections: HomeSection[], showCases: boolean, can: Can): Promise<HomepageNotice | null> {
  const section = shown(sections, "cases");
  if (!section || !(showCases ? can.appearance : can.settings)) return null;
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
    settings: permissions.includes("settings:manage"),
  };
  if (!can.appearance && !can.posts) return null;

  const [layout, { sections }, settings] = await Promise.all([
    siteAppearanceQueries.getLayout(),
    siteAppearanceQueries.getHomepage(),
    siteSettingsQueries.getDefault(),
  ]);
  const notices = await Promise.all([
    checkFeatured(sections, can),
    checkLife(sections, can),
    checkUncategorized(can),
    checkCase(sections, settings?.showCases ?? true, can),
  ]);
  return {
    preparation: !SITE_LAYOUT_REGISTRY[layout].usesHomepage,
    notices: notices.filter((notice) => notice !== null),
  };
}
