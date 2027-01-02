import { PAGE_DRAFT_PERMISSIONS } from "@/modules/page-drafts/client";
import type { AuditSummary } from "./audit-summary";

/** 沒有登入者的操作（排程、登入失敗）使用的操作者。 */
export const SYSTEM_ACTOR_ID = "system";
/** 連續登入失敗但帳號不存在時的對象；不保存輸入的 Email。 */
export const UNKNOWN_ACCOUNT_ID = "unknown-account";

export type AuditTarget = { label: string; href?: string };
/** 資料庫中查得到的對象；`kind` 用來區分文章與案例，`deleted` 表示已軟刪除（使用者為停用）。 */
export type FoundTarget = { name?: string; kind?: string; deleted?: boolean };

type Resource = {
  label: string;
  permissions?: string[];
  href?: string | ((id: string, found: FoundTarget) => string);
  /** 須查詢資料庫確認仍存在。 */
  lookup?: true;
};

const SETTINGS = ["settings:manage"];

const RESOURCES = {
  post: {
    label: "文章與案例", permissions: ["posts:write"], lookup: true,
    href: (id, { kind }) => `/admin/${kind === "CASE" ? "cases" : "posts"}/${id}`,
  },
  tool: { label: "工具", permissions: ["posts:write"], lookup: true, href: (id) => `/admin/tools/${id}` },
  category: { label: "分類", permissions: ["categories:manage"], href: "/admin/categories", lookup: true },
  tag: { label: "標籤", permissions: ["tags:manage"], href: "/admin/tags", lookup: true },
  industry: { label: "產業", permissions: SETTINGS, href: "/admin/cases/industries", lookup: true },
  upload: { label: "媒體", permissions: ["uploads:write"], href: "/admin/media", lookup: true },
  "site-settings": { label: "站點設定", permissions: SETTINGS, href: "/admin/settings" },
  "site-appearance": { label: "外觀與首頁", permissions: PAGE_DRAFT_PERMISSIONS, href: "/admin/appearance" },
  "site-page": { label: "固定頁面", permissions: PAGE_DRAFT_PERMISSIONS, href: "/admin/pages" },
  "contact-inquiry": { label: "合作聯絡", permissions: ["inquiries:manage"], href: (id) => `/admin/inquiries/${id}`, lookup: true },
  "inquiry-type": { label: "邀約類型", permissions: SETTINGS, href: "/admin/inquiries/types", lookup: true },
  "newsletter-subscription": { label: "訂閱者" },
  "newsletter-delivery": { label: "電子報寄送" },
  "newsletter-batch": { label: "補寄批次" },
  "newsletter-preview": { label: "補寄預覽" },
  user: { label: "使用者", permissions: ["users:manage"], href: "/admin/users", lookup: true },
  role: { label: "角色", permissions: ["roles:manage"], href: "/admin/roles", lookup: true },
  "audit-log": { label: "活動紀錄" },
} satisfies Record<string, Resource>;

export type AuditResourceType = keyof typeof RESOURCES;
export const isAuditResourceType = (value: string): value is AuditResourceType => Object.hasOwn(RESOURCES, value);
export const AUDIT_RESOURCE_OPTIONS = Object.entries(RESOURCES).map(([value, { label }]) => ({ value, label }));

/** 共用同一種資料類型的固定頁面；代號與還原紀錄的 scope 相同。 */
const FIXED_PAGES: Partial<Record<string, Resource>> = {
  about: { label: "關於我", permissions: PAGE_DRAFT_PERMISSIONS, href: "/admin/about" },
  collaboration: { label: "合作邀約頁面", permissions: PAGE_DRAFT_PERMISSIONS, href: "/admin/collaboration" },
  services: { label: "服務項目頁面", permissions: PAGE_DRAFT_PERMISSIONS, href: "/admin/services" },
};

/** 在其他頁面編輯的動作。 */
const PAGE_OF_ACTION: Partial<Record<string, Resource>> = {
  "settings.about_updated": FIXED_PAGES.about,
  "page.collaboration_updated": FIXED_PAGES.collaboration,
  "page.services_updated": FIXED_PAGES.services,
  "analytics.advice_rules_updated": { label: "流量建議規則", permissions: ["analytics:view"], href: "/admin/analytics" },
  "inquiry.settings_updated": { label: "聯絡表單設定", permissions: SETTINGS, href: "/admin/inquiries/settings" },
  "newsletter.settings_updated": { label: "電子報設定", permissions: ["subscribers:view"], href: "/admin/subscribers" },
};

type TargetEvent = { action: string; resourceType: string; resourceId: string; summary: AuditSummary };

function resourceOf({ action, resourceType, summary }: TargetEvent): Resource | undefined {
  const restoredPage = action === "revision.restored" ? FIXED_PAGES[String(summary.scope)] : undefined;
  return restoredPage ?? PAGE_OF_ACTION[action] ?? (isAuditResourceType(resourceType) ? RESOURCES[resourceType] : undefined);
}

const allowed = (resource: Resource, permissions: string[]) => resource.permissions?.some((key) => permissions.includes(key)) ?? false;

/** 需要查詢資料庫才能顯示名稱與連結；沒有該頁權限時不查詢。 */
export function needsLookup(event: TargetEvent, permissions: string[]): boolean {
  const resource = resourceOf(event);
  return Boolean(resource?.lookup) && allowed(resource!, permissions);
}

/** 對象的名稱與連結；只有未刪除且有權限時才提供連結。 */
export function auditTargetOf(event: TargetEvent, found: FoundTarget | undefined, permissions: string[]): AuditTarget {
  if (event.resourceType === "user" && event.resourceId === UNKNOWN_ACCOUNT_ID) return { label: "不明帳號" };
  const resource = resourceOf(event);
  if (!resource) return { label: "其他內容" };
  if (!allowed(resource, permissions) || (resource.lookup && !found)) return { label: resource.label };
  const { name, kind, deleted } = found ?? {};
  const type = kind === "CASE" ? "案例" : kind === "ARTICLE" ? "文章" : resource.label;
  const mark = deleted ? (event.resourceType === "user" ? "（已停用）" : "（已刪除）") : "";
  const label = name ? `${type}「${name}${mark}」` : `${type}${mark}`;
  if (deleted || !resource.href) return { label };
  return { label, href: typeof resource.href === "string" ? resource.href : resource.href(event.resourceId, found ?? {}) };
}
