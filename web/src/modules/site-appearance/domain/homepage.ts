import { z } from "zod";
import { isSiteImage } from "@/lib/frontend/site-identity";
import { cuid, flag, integer, text } from "@/lib/validations/fields";

/** 編輯風首頁的六個區塊；預設順序即顯示順序。 */
export const HOME_SECTION_KEYS = ["hero", "featured", "topics", "latest", "about", "life"] as const;
export type HomeSectionKey = (typeof HOME_SECTION_KEYS)[number];

export const HOME_SECTION_LABELS: Record<HomeSectionKey, string> = {
  hero: "主視覺", featured: "編輯精選", topics: "知識主題", latest: "最新文章", about: "關於", life: "生活靈感",
};

/** 每個區塊用得到的欄位；後台只顯示這些，其餘欄位不影響畫面。links 為連結數上限。 */
export const HOME_SECTION_FIELDS: Record<HomeSectionKey, {
  eyebrow?: true; description?: true; image?: true; links?: number; count?: true; categories?: true; posts?: true;
}> = {
  hero: { eyebrow: true, description: true, image: true, links: 1 },
  featured: { description: true, posts: true },
  topics: { categories: true },
  latest: { links: 1, count: true, categories: true },
  about: { description: true, image: true, links: 2 },
  life: { description: true, links: 1, count: true, categories: true },
};

export const NAV_ITEM_KEYS = ["blog", "about", "cases", "collaboration", "contact"] as const;
export type NavItemKey = (typeof NAV_ITEM_KEYS)[number];
export const NAV_ITEM_PATHS: Record<NavItemKey, string> = {
  blog: "/blog", about: "/about", cases: "/cases", collaboration: "/collaboration", contact: "/contact",
};

/** 網址留空時由區塊決定去處（最新文章到文章總覽、生活靈感到生活分類），其他區塊則不顯示該連結。 */
function isSafeHref(href: string) {
  if (!href) return true;
  if (/[\\\s]/.test(href)) return false;
  if (href.startsWith("/")) return !href.startsWith("//");
  return /^(https:\/\/|mailto:)/i.test(href) && URL.canParse(href);
}

const copy = (max: number) => text.trim().max(max, `最多 ${max} 個字`);

export const homeSectionSchema = z.object({
  key: z.enum(HOME_SECTION_KEYS, "未知的首頁區塊"),
  enabled: flag,
  eyebrow: copy(60),
  title: copy(80),
  description: copy(400),
  image: text.trim().refine((value) => !value || isSiteImage(value), "請使用站內或指定 CDN 的圖片"),
  imageAlt: copy(120),
  links: z.array(z.object({
    label: copy(40).refine(Boolean, "請填寫連結文字"),
    href: text.trim().refine(isSafeHref, "連結須為站內路徑、https 網址或 mailto"),
  })).max(2, "最多兩個連結"),
  count: integer.min(1, "篇數至少為 1").max(12, "篇數最多為 12"),
  categoryIds: z.array(cuid).max(30, "最多 30 個分類"),
  postIds: z.array(cuid).max(3, "編輯精選最多三篇"),
});

export const navItemSchema = z.object({ key: z.enum(NAV_ITEM_KEYS, "未知的導覽項目"), label: copy(20), enabled: flag });

/** 每個內建項目必須剛好出現一次，陣列順序即顯示順序。 */
function eachOnce(keys: readonly string[]) {
  return (items: { key: string }[]) => items.length === keys.length && new Set(items.map((item) => item.key)).size === keys.length;
}

const homeSectionsSchema = z.array(homeSectionSchema).refine(eachOnce(HOME_SECTION_KEYS), "每個首頁區塊必須剛好出現一次");
const navItemsSchema = z.array(navItemSchema).refine(eachOnce(NAV_ITEM_KEYS), "每個導覽項目必須剛好出現一次");
export const homepageSchema = z.object({ sections: homeSectionsSchema, navItems: navItemsSchema }).strict();

export type HomeSection = z.infer<typeof homeSectionSchema>;
export type NavItemSetting = z.infer<typeof navItemSchema>;
export type Homepage = z.infer<typeof homepageSchema>;

/** 以空白欄位建立區塊，只列出不同之處。 */
function section(key: HomeSectionKey, patch: Partial<HomeSection> = {}): HomeSection {
  return {
    key, enabled: true, eyebrow: "", title: "", description: "", image: "", imageAlt: "",
    links: [], count: 6, categoryIds: [], postIds: [], ...patch,
  };
}

/** 尚未設定時的內容；後台會帶入這些值，清空後就維持空白。 */
export const DEFAULT_HOMEPAGE: Homepage = {
  sections: [
    section("hero"),
    section("featured", { title: "編輯精選" }),
    section("topics", { title: "探索知識主題" }),
    section("latest", { title: "最新文章", links: [{ label: "所有文章", href: "" }] }),
    section("about", { links: [{ label: "關於我", href: "/about" }, { label: "合作邀約", href: "/collaboration" }] }),
    section("life", { title: "生活靈感", links: [{ label: "更多日常", href: "" }], count: 3 }),
  ],
  navItems: [
    { key: "blog", label: "文章總覽", enabled: true },
    { key: "about", label: "關於我", enabled: true },
    { key: "cases", label: "實戰案例", enabled: true },
    { key: "collaboration", label: "合作邀約", enabled: true },
    { key: "contact", label: "聯絡我", enabled: true },
  ],
};
