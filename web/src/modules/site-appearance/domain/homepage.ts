import { z } from "zod";
import { badRequest } from "@/lib/errors";
import { isSiteImage } from "@/lib/frontend/site-identity";
import { cuid, flag, integer, text } from "@/lib/validations/fields";
import { copy, draftLinkSchema, isSafeHref, linkSchema } from "./copy-fields";
import { placementLabel, SECTION_EXTRA_LABELS, type LayoutBlockKey } from "./declarations";
import {
  defaultArrangement, draftLayoutFields, findMergedProblems, isSame, omitUnchangedLayoutKeys, publishLayoutFields, type SectionExtras,
} from "./layout-content";
import { insertMissing } from "./stored-items";

/** 共用首頁設定的區塊；預設順序即顯示順序。 */
export const HOME_SECTION_KEYS = ["hero", "featured", "topics", "latest", "cases", "about", "life"] as const;
export type HomeSectionKey = (typeof HOME_SECTION_KEYS)[number];

export const HOME_SECTION_LABELS: Record<HomeSectionKey, string> = {
  hero: "主視覺", featured: "編輯精選", topics: "知識主題", latest: "最新文章", cases: "精選案例", about: "關於", life: "生活靈感",
};

/** 每個區塊用得到的欄位；後台只顯示這些，其餘欄位不影響畫面。links 為連結數上限。 */
export const HOME_SECTION_FIELDS: Record<HomeSectionKey, {
  /** 眉標每個區塊都有，不列在這裡。 */
  sticker?: true; description?: true; image?: true; links?: number; count?: true; categories?: true; posts?: true;
  excludeFeatured?: true; featuredCase?: true;
}> = {
  hero: { sticker: true, description: true, image: true, links: 2 },
  featured: { sticker: true, description: true, links: 1, posts: true },
  topics: { categories: true },
  latest: { sticker: true, links: 1, count: true, categories: true, excludeFeatured: true },
  cases: { sticker: true, description: true, links: 1, featuredCase: true },
  about: { description: true, image: true, links: 2 },
  life: { description: true, links: 1, count: true, categories: true },
};

export const NAV_ITEM_KEYS = ["blog", "about", "cases", "collaboration", "contact", "services", "tools"] as const;
export type NavItemKey = (typeof NAV_ITEM_KEYS)[number];
export const NAV_ITEM_PATHS: Record<NavItemKey, string> = {
  blog: "/blog", about: "/about", cases: "/cases", collaboration: "/collaboration", contact: "/contact", services: "/services",
  tools: "/tools",
};

/** 隨首頁草稿發布的頁面開關；公開值存在站點設定的同名欄位，適用所有版型。 */
export const PAGE_SWITCH_KEYS = [
  "showBlogLink", "showAbout", "showCases", "showSearchEntry", "showFooterSocial", "showFooterNewsletter",
] as const;
export type PageSwitches = Record<(typeof PAGE_SWITCH_KEYS)[number], boolean>;
/** 尚未建立站點設定時的值，與資料表的預設值相同。 */
const DEFAULT_PAGE_SWITCHES: PageSwitches = {
  showBlogLink: true, showAbout: false, showCases: true, showSearchEntry: true, showFooterSocial: true, showFooterNewsletter: true,
};

/** 只取出有值的開關；舊草稿與舊版本紀錄沒有這些欄位，沿用公開的值。 */
export function pickPageSwitches(source: object | null | undefined): Partial<PageSwitches> {
  const record = (source ?? {}) as Record<string, unknown>;
  return Object.fromEntries(PAGE_SWITCH_KEYS.filter((key) => typeof record[key] === "boolean").map((key) => [key, record[key]]));
}

/** 由站點設定讀出目前公開的開關。 */
export function publicPageSwitches(settings: object | null | undefined): PageSwitches {
  return { ...DEFAULT_PAGE_SWITCHES, ...pickPageSwitches(settings) };
}

/** 畫面要套用的開關；draft 只由草稿預覽傳入，取代公開的值。 */
export function resolvePageSwitches(settings: object | null | undefined, draft?: object): PageSwitches {
  return { ...publicPageSwitches(settings), ...pickPageSwitches(draft) };
}

/** 精選文章在首頁改用的封面；不影響文章本身與其他頁面。 */
const coverOverrideSchema = z.object({
  postId: cuid,
  image: text.trim().refine((value) => value !== "" && isSiteImage(value), "請使用站內或指定 CDN 的圖片"),
  imageAlt: copy(120).refine(Boolean, "請填寫替代文字"),
});

export const homeSectionSchema = z.object({
  key: z.enum(HOME_SECTION_KEYS, "未知的首頁區塊"),
  enabled: flag,
  eyebrow: copy(60),
  title: copy(80),
  description: copy(400),
  image: text.trim().refine((value) => !value || isSiteImage(value), "請使用站內或指定 CDN 的圖片"),
  imageAlt: copy(120),
  links: z.array(linkSchema).max(2, "最多兩個連結"),
  count: integer.min(1, "篇數至少為 1").max(12, "篇數最多為 12"),
  categoryIds: z.array(cuid).max(30, "最多 30 個分類"),
  postIds: z.array(cuid).max(3, "編輯精選最多三篇"),
  // 較晚加入的欄位一律有預設值，舊設定、舊草稿與舊版本紀錄缺少時仍可讀取
  sticker: copy(40).default(""),
  coverOverrides: z.array(coverOverrideSchema).max(3, "專用封面最多三張").default([]),
  excludeFeatured: flag.default(true),
  // 精選案例區塊指定的一筆案例；空字串代表未指定
  caseId: z.union([z.literal(""), cuid], "精選案例的識別碼不正確").default(""),
});

export const navItemSchema = z.object({ key: z.enum(NAV_ITEM_KEYS, "未知的導覽項目"), label: copy(20), enabled: flag });

/** 每個內建項目必須剛好出現一次，陣列順序即顯示順序。 */
function eachOnce(keys: readonly string[]) {
  return (items: { key: string }[]) => items.length === keys.length && new Set(items.map((item) => item.key)).size === keys.length;
}

/**
 * 驗證前移除不在精選清單的專用封面：畫面上看不到、也改不到，留著會擋住圖片刪除。
 * 型別不符的內容原樣交給後面的驗證回報。
 */
function dropOrphanCovers(sections: unknown) {
  if (!Array.isArray(sections)) return sections;
  return sections.map((item) => {
    const { postIds, coverOverrides } = (item ?? {}) as { postIds?: unknown; coverOverrides?: unknown };
    if (!Array.isArray(postIds) || !Array.isArray(coverOverrides)) return item;
    return { ...item, coverOverrides: coverOverrides.filter((cover) => postIds.includes(cover?.postId)) };
  });
}

const homeSectionsSchema = z.preprocess(
  dropOrphanCovers,
  z.array(homeSectionSchema).refine(eachOnce(HOME_SECTION_KEYS), "每個首頁區塊必須剛好出現一次"),
);
const navItemsSchema = z.array(navItemSchema).refine(eachOnce(NAV_ITEM_KEYS), "每個導覽項目必須剛好出現一次");
const pageSwitchFields = {
  showBlogLink: flag.optional(), showAbout: flag.optional(), showCases: flag.optional(),
  showSearchEntry: flag.optional(), showFooterSocial: flag.optional(), showFooterNewsletter: flag.optional(),
};
/** 區塊、導覽與頁面開關；不含只能隨草稿發布的版型欄位。 */
export const homepageSchema = z.object({ sections: homeSectionsSchema, navItems: navItemsSchema, ...pageSwitchFields }).strict();
const publishableHomepageSchema = homepageSchema.extend(publishLayoutFields);

export type HomeSection = z.infer<typeof homeSectionSchema>;
export type NavItemSetting = z.infer<typeof navItemSchema>;
export type Homepage = z.infer<typeof publishableHomepageSchema>;

/** 草稿只檢查結構與長度，允許尚未填完；完整驗證在發布時執行。 */
export const homepageDraftSchema = z.object({
  sections: z.preprocess(dropOrphanCovers, z.array(homeSectionSchema.extend({
    image: copy(2000),
    links: z.array(draftLinkSchema).max(2, "最多兩個連結"),
    count: integer.min(0).max(999),
    categoryIds: z.array(copy(60)).max(30, "最多 30 個分類"),
    postIds: z.array(copy(60)).max(3, "編輯精選最多三篇"),
    coverOverrides: z.array(z.object({ postId: copy(60), image: copy(2000), imageAlt: copy(120) }))
      .max(3, "專用封面最多三張").default([]),
    caseId: copy(60).default(""),
  })).refine(eachOnce(HOME_SECTION_KEYS), "每個首頁區塊必須剛好出現一次")),
  navItems: navItemsSchema,
  ...pageSwitchFields,
  ...draftLayoutFields,
}).strict();

/** 把 zod 的欄位路徑換成畫面上看得到的名稱；不帶入使用者輸入的內容。 */
function describeIssue(content: Homepage, path: PropertyKey[], message: string) {
  const [list, index, field, linkIndex, linkField] = path;
  if (list === "placements" && typeof index === "string") {
    const where = field === "alt" ? "替代文字" : field === "image" ? "圖片" : "";
    return `版面圖片「${placementLabel(index)}」${where}：${message}`;
  }
  if (list === "sectionExtras" && typeof index === "string" && Object.hasOwn(SECTION_EXTRA_LABELS, index)) {
    const where = field === "links" && typeof linkIndex === "number" ? `連結 ${linkIndex + 1}${linkField === "label" ? "文字" : "網址"}` : "";
    return `區塊「${SECTION_EXTRA_LABELS[index as keyof typeof SECTION_EXTRA_LABELS]}」${where}：${message}`;
  }
  if (list !== "sections" || typeof index !== "number") return message;
  const name = HOME_SECTION_LABELS[content.sections[index].key];
  const fields: Record<string, string> = {
    eyebrow: "眉標", sticker: "貼紙文字", title: "標題", description: "描述", image: "圖片", imageAlt: "圖片替代文字",
    count: "篇數", categoryIds: "分類", postIds: "精選文章", coverOverrides: "專用封面", caseId: "指定案例",
  };
  let where = fields[String(field)] ?? "";
  if (field === "links" && typeof linkIndex === "number") {
    where = `連結 ${linkIndex + 1}${linkField === "label" ? "文字" : "網址"}`;
  } else if (field === "coverOverrides" && typeof linkIndex === "number") {
    where = `專用封面 ${linkIndex + 1} ${linkField === "imageAlt" ? "替代文字" : "圖片"}`;
  }
  return `首頁區塊「${name}」${where}：${message}`;
}

/** 接在問題項目後：這一項自己沒改，是目前公開的內容有問題。 */
export const PUBLIC_PROBLEM_HINT = "（目前公開的內容，請在此一併修正）";

/** 草稿併入公開值後的完整驗證。 */
export function assertPublishableMerge(draft: Homepage, merged: Homepage) {
  const problems = findMergedProblems(draft, merged).map(({ path, message, fromPublic }) => (
    describeIssue(merged, path, message) + (fromPublic ? PUBLIC_PROBLEM_HINT : "")
  ));
  // 版型、編排與服務標題都可能沿用公開值，併入後才知道 V9 實際會顯示什麼
  problems.push(...findBlankV9Titles(merged));
  if (problems.length) throw badRequest(problems.join("\n"));
}

/** 只靠文字與圖片的區塊，全部留空時前台不顯示。 */
export function isBlankSection({ key, eyebrow, title, description, image }: HomeSection) {
  return (key === "hero" || key === "about") && !(eyebrow || title || description || image);
}

/** 前台會顯示的區塊必須有標題。 */
export function requiresTitle(section: HomeSection) {
  return section.enabled && !isBlankSection(section);
}

/** V9 區塊使用的共用首頁區塊；專業服務與工具箱的內容不在共用首頁。 */
const sectionKeyOf = (block: LayoutBlockKey) => (block === "content" ? "featured" : block);

/** 換算成 V9 實際的開關：依編排決定，共用區塊自己的開關只影響其他版型；V9 沒有的區塊視為關閉。 */
export function applyV9Switches(sections: HomeSection[], arrangement = defaultArrangement("V9")): HomeSection[] {
  const shown = new Set<string>(arrangement.blocks.filter(({ enabled }) => enabled).map(({ key }) => sectionKeyOf(key)));
  return sections.map((section) => ({ ...section, enabled: shown.has(section.key) }));
}

/** 標題存在版型補充內容、不在共用首頁的區塊。 */
const EXTRA_TITLE_BLOCKS = ["services", "tools"] as const;
const extraTitleProblem = (key: (typeof EXTRA_TITLE_BLOCKS)[number]) => `區塊「${SECTION_EXTRA_LABELS[key]}」標題：請填寫標題`;
const isExtraTitleBlock = (key: LayoutBlockKey): key is (typeof EXTRA_TITLE_BLOCKS)[number] =>
  (EXTRA_TITLE_BLOCKS as readonly string[]).includes(key);

/**
 * V9 開啟的區塊必須有標題；主視覺與關於全部留空時不顯示，照舊可以發布。
 * 傳入併入公開值之後的完整內容：缺少的部分視為沒有內容。
 */
export function findBlankV9Titles({ layout, arrangements, sectionExtras, sections }: Homepage): string[] {
  if (layout !== "V9") return [];
  const { blocks } = arrangements?.V9 ?? defaultArrangement("V9");
  return blocks.flatMap(({ key, enabled }) => {
    if (!enabled) return [];
    if (isExtraTitleBlock(key)) return sectionExtras?.[key]?.title.trim() ? [] : [extraTitleProblem(key)];
    const section = sections.find((item) => item.key === sectionKeyOf(key));
    return !section || section.title.trim() || isBlankSection(section) ? [] : [`首頁區塊「${HOME_SECTION_LABELS[section.key]}」標題：請填寫標題`];
  });
}

/** 發布前的完整驗證；失敗時逐項指出需要補上的欄位。 */
export function parsePublishableHomepage(draft: Homepage): Homepage {
  const content = fillAddedFields(draft);
  const parsed = publishableHomepageSchema.safeParse(content);
  const problems = parsed.success ? [] : parsed.error.issues.map((issue) => describeIssue(content, issue.path, issue.message));
  for (const section of content.sections) {
    if (requiresTitle(section) && !section.title.trim()) problems.push(`首頁區塊「${HOME_SECTION_LABELS[section.key]}」標題：請填寫標題`);
  }
  // 草稿沒有帶專業服務或工具箱時會沿用公開的值，這裡無從判斷，由併入後的檢查負責
  const inherited = EXTRA_TITLE_BLOCKS.filter((key) => !content.sectionExtras?.[key]).map(extraTitleProblem);
  problems.push(...findBlankV9Titles(content).filter((problem) => !problems.includes(problem) && !inherited.includes(problem)));
  for (const item of content.navItems) {
    if (!item.label.trim()) problems.push(`導覽項目 ${NAV_ITEM_PATHS[item.key]}：請填寫名稱`);
  }
  if (!parsed.success || problems.length) throw badRequest(problems.join("\n"));
  return parsed.data;
}

const usableLinks = (links: HomeSection["links"]) => links.filter((link) => link.label.trim() && isSafeHref(link.href));

const PAGE_SWITCH_LABELS: Record<(typeof PAGE_SWITCH_KEYS)[number], string> = {
  showBlogLink: "文章總覽開關", showAbout: "關於我開關", showCases: "實戰案例開關", showSearchEntry: "搜尋入口開關",
  showFooterSocial: "頁尾社群開關", showFooterNewsletter: "頁尾訂閱開關",
};

/** 比較前略過畫面上的空白列，與送出草稿時相同。 */
const comparable = (section: HomeSection) => ({
  ...section,
  links: section.links.filter((link) => link.label.trim() || link.href.trim()),
  coverOverrides: section.coverOverrides.filter((cover) => cover.image),
});

/** 清單型內容逐項比較；順序不同另外列出。 */
function changedItems<T extends { key: string }>(
  draft: T[], published: T[], order: string, nameOf: (key: T["key"]) => string, view: (item: T) => object = (item) => item,
) {
  const keys = (items: T[]) => items.map(({ key }) => key).join();
  const changed = draft.filter((item) => {
    const now = published.find(({ key }) => key === item.key);
    return !now || !isSame(view(item), view(now));
  }).map(({ key }) => nameOf(key));
  return keys(draft) === keys(published) ? changed : [order, ...changed];
}

/**
 * 草稿和公開內容不同的項目，也就是發布後會改變公開內容的部分；空陣列代表兩者相同。
 * 版型欄位缺少的鍵沿用公開值，不列出。
 */
export function describeDraftChanges(
  draft: Homepage, published: Homepage & { layout?: string }, services: ReadonlyArray<{ id: string; name: string }> = [],
): string[] {
  const placementName = (key: string) => {
    const service = services.find(({ id }) => key === `service:${id}`);
    return service ? `${placementLabel(key)}：${service.name}` : placementLabel(key);
  };
  const [mine, theirs] = [fillAddedFields(draft), fillAddedFields(published)];
  const edits = omitUnchangedLayoutKeys(Object.fromEntries(
    (["layout", "placements", "arrangements", "sectionExtras"] as const)
      .filter((key) => draft[key] !== undefined).map((key) => [key, draft[key]]),
  ) as Pick<Homepage, "layout" | "placements" | "arrangements" | "sectionExtras">, published);
  const switches = [publicPageSwitches(draft), publicPageSwitches(published)];
  // 多個項目可能同名（例如都已下架的服務圖片），清單只列一次
  return [...new Set([
    ...(edits.layout === undefined ? [] : ["版型"]),
    ...changedItems(mine.sections, theirs.sections, "首頁區塊順序", (key) => `首頁區塊「${HOME_SECTION_LABELS[key]}」`, comparable),
    ...changedItems(mine.navItems, theirs.navItems, "導覽順序", (key) => `導覽項目 ${NAV_ITEM_PATHS[key]}`),
    ...PAGE_SWITCH_KEYS.filter((key) => switches[0][key] !== switches[1][key]).map((key) => PAGE_SWITCH_LABELS[key]),
    ...Object.keys(edits.placements ?? {}).map((key) => `版面圖片「${placementName(key)}」`),
    ...Object.keys(edits.arrangements ?? {}).map((key) => `版型編排（${key}）`),
    ...Object.keys(edits.sectionExtras ?? {}).map((key) => `區塊「${SECTION_EXTRA_LABELS[key as keyof typeof SECTION_EXTRA_LABELS]}」`),
  ])];
}

/** 草稿預覽用：略過尚未填完或不安全的值，呈現發布後會看到的畫面。 */
export function toRenderableHomepage(content: Homepage): Homepage {
  const { sections, navItems, ...switches } = fillAddedFields(content);
  const { placements, sectionExtras } = switches;
  return {
    ...switches,
    ...(sectionExtras && {
      sectionExtras: Object.fromEntries(Object.entries(sectionExtras).map(
        ([key, extra]) => [key, "links" in extra ? { ...extra, links: usableLinks(extra.links) } : extra],
      )) as SectionExtras,
    }),
    ...(placements && {
      placements: Object.fromEntries(Object.entries(placements).filter(([, { image }]) => image && isSiteImage(image))),
    }),
    sections: sections.map((section) => ({
      ...section,
      image: isSiteImage(section.image) ? section.image : "",
      coverOverrides: section.coverOverrides.filter((cover) => cover.image && isSiteImage(cover.image)),
      links: usableLinks(section.links),
      count: Math.min(12, Math.max(1, section.count)),
    })),
    navItems: navItems.map((item) => (item.label.trim() ? item : DEFAULT_HOMEPAGE.navItems.find(({ key }) => key === item.key)!)),
  };
}

/** 較晚加入的欄位的預設值；與 homeSectionSchema 的 default 相同。 */
function addedFields() {
  return { sticker: "", coverOverrides: [], excludeFeatured: true, caseId: "" };
}

/** 草稿原樣保存，舊草稿可能沒有較晚加入的欄位、區塊或導覽項目；顯示、編輯或發布前先補齊。 */
export function fillAddedFields({ sections, navItems, ...rest }: Homepage): Homepage {
  const filled = sections.map((item) => ({ ...addedFields(), ...item }));
  return {
    sections: insertMissing(filled, DEFAULT_HOMEPAGE.sections), navItems: insertMissing(navItems, DEFAULT_HOMEPAGE.navItems), ...rest,
  };
}

/** 以空白欄位建立區塊，只列出不同之處。 */
function section(key: HomeSectionKey, patch: Partial<HomeSection> = {}): HomeSection {
  return {
    key, enabled: true, eyebrow: "", title: "", description: "", image: "", imageAlt: "",
    links: [], count: 6, categoryIds: [], postIds: [], ...addedFields(), ...patch,
  };
}

/** 尚未設定時的內容；後台會帶入這些值，清空後就維持空白。 */
export const DEFAULT_HOMEPAGE: Homepage = {
  sections: [
    section("hero"),
    section("featured", { title: "編輯精選" }),
    section("topics", { title: "探索知識主題" }),
    section("latest", { title: "最新文章", links: [{ label: "所有文章", href: "" }] }),
    section("cases", { title: "精選案例", links: [{ label: "所有案例", href: "" }] }),
    section("about", { links: [{ label: "關於我", href: "/about" }, { label: "合作邀約", href: "/collaboration" }] }),
    section("life", { title: "生活靈感", links: [{ label: "更多日常", href: "" }], count: 3 }),
  ],
  navItems: [
    { key: "blog", label: "文章總覽", enabled: true },
    { key: "services", label: "服務項目", enabled: false },
    { key: "about", label: "關於我", enabled: true },
    { key: "cases", label: "實戰案例", enabled: true },
    { key: "tools", label: "工具箱", enabled: false },
    { key: "contact", label: "合作聯絡", enabled: true },
    { key: "collaboration", label: "合作邀約", enabled: false },
  ],
};
