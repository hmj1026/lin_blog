import { isDeepStrictEqual } from "node:util";
import type { RevisionField } from "./revision";

/** 變更紀錄畫面使用的欄位名稱，與各編輯表單一致。 */
export const REVISION_FIELD_LABELS: Record<RevisionField, string> = {
  sections: "首頁區塊", navItems: "導覽項目", layout: "版型", arrangements: "版型編排", sectionExtras: "區塊補充內容", placements: "版面圖片",
  showBlogLink: "文章總覽：顯示在導覽", showCases: "實戰案例：公開案例頁",
  showSearchEntry: "搜尋入口：顯示在頁首", showFooterSocial: "社群連結：顯示在頁尾", showFooterNewsletter: "電子報訂閱：顯示在頁尾",
  siteName: "站點名稱", authorName: "作者名稱", authorTitle: "作者頭銜",
  authorAvatar: "作者頭像", brandLogo: "品牌標誌", siteTagline: "站點標語", siteDescription: "站點描述",
  contactEmail: "聯絡信箱", copyrightText: "版權文字",
  heroBadge: "Hero Badge 文字", heroTitle: "Hero 主標題", heroSubtitle: "Hero 副標題", heroImage: "Hero 圖片",
  statsArticles: "統計：文章數", statsSubscribers: "統計：訂閱數", statsRating: "統計：評分",
  featuredTitle: "熱門精選標題", featuredDesc: "熱門精選說明", categoriesTitle: "分類區塊標題", categoriesDesc: "分類區塊說明",
  latestTitle: "最新文章區塊標題", latestDesc: "最新文章區塊說明", communityTitle: "社群區塊標題", communityDesc: "社群區塊說明",
  showNewsletter: "顯示 Newsletter 訂閱區塊", newsletterTitle: "Newsletter 標題", newsletterDesc: "Newsletter 說明", newsletterConfirmHint: "Newsletter 確認信提示",
  showContact: "發布聯絡我頁面", contactTitle: "聯絡頁標題", contactDesc: "聯絡頁說明",
  showFacebook: "顯示 Facebook", facebookUrl: "Facebook 網址", showInstagram: "顯示 Instagram", instagramUrl: "Instagram 網址",
  showThreads: "顯示 Threads", threadsUrl: "Threads 網址", showLine: "顯示 LINE", lineUrl: "LINE 網址", showAbout: "關於我：公開頁面並顯示在導覽",
  aboutTitle: "標題", aboutContent: "內容", aboutAllowRawHtml: "原始 HTML 模式", aboutShowRawHtmlToc: "顯示系統目錄",
  aboutSeoTitle: "SEO 標題", aboutSeoDescription: "SEO 說明", aboutHideTitle: "隱藏頁面標題區",
  aboutExcerpt: "摘要", aboutPortrait: "人物圖片", aboutPortraitAlt: "人物圖片替代文字",
  title: "標題", content: "內容", allowRawHtml: "原始 HTML 模式", showRawHtmlToc: "顯示系統目錄",
  seoTitle: "SEO 標題", seoDescription: "SEO 說明", published: "前台啟用此頁",
  intro: "說明", concerns: "你的困擾", services: "服務", caseId: "案例", steps: "合作流程", ogImage: "分享圖片",
  slug: "網址代稱", name: "名稱", enabled: "啟用", showInNav: "顯示於導覽", navOrder: "排序", purpose: "用途",
  key: "識別鍵", permissionKeys: "權限", email: "Email", roleId: "角色",
};

const NESTED_LABELS: Record<string, string> = {
  enabled: "顯示", eyebrow: "眉標", title: "標題", description: "說明", image: "圖片", imageAlt: "圖片替代文字",
  links: "連結", count: "篇數", categoryIds: "指定分類", postIds: "指定文章", caseId: "精選案例", label: "名稱",
};

const EMPTY = "（空白）";
const PURPOSES: Record<string, string> = { PROFESSIONAL: "專業", LIFE: "生活", HIDDEN: "隱藏" };

type Names = ReadonlyMap<string, string>;

/** 把保存的值轉成可閱讀的文字；`names` 用來把角色與權限的識別碼換成名稱。 */
export function formatRevisionValue(field: string, value: unknown, names: Names = new Map()): string {
  if (value === null || value === undefined || value === "") return EMPTY;
  if (typeof value === "boolean") return value ? "是" : "否";
  if (field === "purpose") return PURPOSES[String(value)] ?? String(value);
  if (field === "caseId") return names.get(String(value)) ?? "已刪除的項目";
  if (!Array.isArray(value)) return names.get(String(value)) ?? String(value);
  if (value.length === 0) return EMPTY;
  if (field === "links") return value.map(({ label, href }) => `${label}（${href || "預設網址"}）`).join("、");
  if (field === "categoryIds" || field === "postIds") return value.map((id) => names.get(String(id)) ?? "已刪除的項目").join("、");
  return value.map((item) => names.get(String(item)) ?? String(item)).join("、");
}

export type RevisionChange = { label: string; revision: string; current: string };

/** 兩邊都沒有內容（例如 null 與空字串）。 */
export const isBlankChange = ({ revision, current }: RevisionChange) => revision === EMPTY && current === EMPTY;
export type KeyedItem = { key: string } & Record<string, unknown>;

/** 逐項比較首頁區塊、導覽或服務，只列出不同的欄位；順序不同時另外列出。`names` 是項目名稱，`references` 是指定分類與文章的名稱。 */
export function describeKeyedItems(
  label: string, revision: KeyedItem[], current: KeyedItem[], names: Names, references: Names, labels = NESTED_LABELS,
): RevisionChange[] {
  const nameOf = (key: string) => names.get(key) ?? key;
  const changes: RevisionChange[] = [];
  const order = (items: KeyedItem[]) => items.map(({ key }) => nameOf(key)).join("、");
  if (order(revision) !== order(current)) changes.push({ label: `${label}順序`, revision: order(revision), current: order(current) });
  for (const item of revision) {
    const now = current.find(({ key }) => key === item.key);
    for (const [field, fieldLabel] of Object.entries(labels)) {
      if (!(field in item) || isDeepStrictEqual(item[field], now?.[field])) continue;
      changes.push({
        label: `${nameOf(item.key)}：${fieldLabel}`,
        revision: formatRevisionValue(field, item[field], references), current: formatRevisionValue(field, now?.[field], references),
      });
    }
  }
  return changes;
}

const SERVICE_LABELS: Record<string, string> = { enabled: "上架", name: "名稱", summary: "一句說明", items: "服務內容" };
type ServicesContent = {
  services?: Array<{ id: string; name: string } & Record<string, unknown>>;
  concerns?: Array<{ text: string; serviceId: string }>;
  steps?: Array<{ title: string; description: string }>;
};

/** 服務項目頁的清單欄位；其他欄位回傳 null，由一般方式比較。 */
export function describeServicesField(field: string, revision: ServicesContent, current: ServicesContent): RevisionChange[] | null {
  const namesOf = ({ services = [] }: ServicesContent) => services.map(({ id, name }) => [id, name || "未命名的服務"] as const);
  if (field === "services") {
    const keyed = ({ services = [] }: ServicesContent): KeyedItem[] => services.map((service) => ({ ...service, key: service.id }));
    const names = new Map([...namesOf(revision), ...namesOf(current)]);
    return describeKeyedItems("服務", keyed(revision), keyed(current), names, new Map(), SERVICE_LABELS);
  }
  if (field !== "concerns" && field !== "steps") return null;
  const lines = (content: ServicesContent) => {
    const names = new Map(namesOf(content));
    return field === "steps"
      ? content.steps?.map(({ title, description }) => (description ? `${title}（${description}）` : title))
      : content.concerns?.map(({ text, serviceId }) => `${text}（${names.get(serviceId) ?? "未選擇服務"}）`);
  };
  return [{
    label: REVISION_FIELD_LABELS[field], revision: formatRevisionValue(field, lines(revision)), current: formatRevisionValue(field, lines(current)),
  }];
}
