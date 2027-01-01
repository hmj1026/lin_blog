import { isDeepStrictEqual } from "node:util";

export { REVISION_LIMIT, SINGLETON_ID } from "./constants";

export type RevisionKind = "UPDATE" | "RESTORE" | "MERGE";
export type Snapshot = Record<string, unknown>;

/**
 * 各項目可保存的欄位；未列出的欄位（密碼、憑證、寄信設定等）不會進入變更紀錄。
 * 站點設定不含寄信開關與額度：還原舊設定不可意外恢復寄信。
 */
export const REVISION_FIELDS = {
  homepage: [
    "sections", "navItems", "showBlogLink", "showAbout", "showCases", "showSearchEntry", "showFooterSocial", "showFooterNewsletter", "layout", "arrangements", "sectionExtras", "placements",
  ],
  "site-settings": [
    "siteName", "authorName", "authorTitle", "authorAvatar", "brandLogo", "siteTagline", "siteDescription",
    "contactEmail", "copyrightText", "heroBadge", "heroTitle", "heroSubtitle", "heroImage",
    "statsArticles", "statsSubscribers", "statsRating", "featuredTitle", "featuredDesc", "categoriesTitle", "categoriesDesc",
    "latestTitle", "latestDesc", "communityTitle", "communityDesc", "showNewsletter", "newsletterTitle", "newsletterDesc", "newsletterConfirmHint",
    "showContact", "contactTitle", "contactDesc", "showFacebook", "facebookUrl", "showInstagram", "instagramUrl",
    "showThreads", "threadsUrl", "showLine", "lineUrl",
  ],
  about: [
    "aboutTitle", "aboutContent", "aboutAllowRawHtml", "aboutShowRawHtmlToc",
    "aboutSeoTitle", "aboutSeoDescription", "aboutHideTitle", "aboutExcerpt", "aboutPortrait", "aboutPortraitAlt",
  ],
  collaboration: ["title", "content", "allowRawHtml", "showRawHtmlToc", "seoTitle", "seoDescription", "published"],
  services: ["title", "intro", "concerns", "services", "caseId", "steps", "seoTitle", "seoDescription", "ogImage", "published"],
  tool: ["slug", "content"],
  category: ["slug", "name", "showInNav", "navOrder", "purpose"],
  tag: ["slug", "name"],
  industry: ["slug", "name", "enabled"],
  role: ["key", "name", "permissionKeys"],
  user: ["email", "name", "roleId"],
} as const satisfies Record<string, readonly string[]>;

export type RevisionResource = keyof typeof REVISION_FIELDS;
export type RevisionField = (typeof REVISION_FIELDS)[RevisionResource][number];

export function isRevisionResource(value: string): value is RevisionResource {
  return Object.hasOwn(REVISION_FIELDS, value);
}

/** 只留下該項目允許保存的欄位。 */
export function toSnapshot(resource: RevisionResource, value: object): Snapshot {
  const record = value as Snapshot;
  return Object.fromEntries(
    REVISION_FIELDS[resource].filter((field) => record[field] !== undefined).map((field) => [field, record[field]])
  );
}

/** 有變化的欄位；`from` 沒有的欄位不算變化，因為還原時會保留目前值。 */
export function changedFields(resource: RevisionResource, from: Snapshot, to: Snapshot): RevisionField[] {
  return REVISION_FIELDS[resource].filter((field) => field in from && !isDeepStrictEqual(from[field], to[field]));
}
