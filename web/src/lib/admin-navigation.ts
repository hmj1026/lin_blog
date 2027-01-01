import { PAGE_DRAFT_PERMISSIONS } from "@/modules/page-drafts/client";

export type AdminNavigationIcon = "dashboard" | "content" | "media" | "appearance" | "contacts" | "settings" | "tools";

export type AdminNavigationTab = {
  href: string;
  label: string;
  /** 這些路徑與其下層都屬於這個頁籤。 */
  paths: string[];
};

export type AdminNavigationSection = {
  label: string;
  icon: AdminNavigationIcon;
  /** 第一個有權限的頁籤。 */
  href: string;
  tabs: AdminNavigationTab[];
  /** 未讀筆數；沒有未讀時不提供。 */
  unread?: number;
};

type PageDefinition = {
  href: string;
  label: string;
  /** 多個權限代表具有任一項即可。 */
  permission: string | string[];
};

/** 頁籤可包含多個頁面，連到其中第一個有權限的。 */
type TabDefinition = PageDefinition | { label: string; pages: PageDefinition[] };

const INQUIRY_PAGES: PageDefinition[] = [
  { href: "/admin/inquiries", label: "收件", permission: "inquiries:manage" },
  { href: "/admin/inquiries/settings", label: "表單設定", permission: "settings:manage" },
  { href: "/admin/inquiries/types", label: "邀約類型", permission: "settings:manage" },
];

const FIXED_PAGES: PageDefinition[] = [
  { href: "/admin/about", label: "關於我", permission: PAGE_DRAFT_PERMISSIONS },
  { href: "/admin/services", label: "服務項目", permission: PAGE_DRAFT_PERMISSIONS },
  { href: "/admin/collaboration", label: "合作邀約", permission: PAGE_DRAFT_PERMISSIONS },
];

/** 選單與頁籤的唯一定義；新增後台頁面時在這裡登錄。 */
const SECTIONS: Array<{ label: string; icon: AdminNavigationIcon; tabs: TabDefinition[] }> = [
  {
    label: "儀表板",
    icon: "dashboard",
    tabs: [
      { href: "/admin", label: "總覽", permission: "admin:access" },
      { href: "/admin/analytics", label: "流量分析", permission: "analytics:view" },
      { href: "/admin/audit", label: "活動紀錄", permission: "audit:view" },
    ],
  },
  {
    label: "內容管理",
    icon: "content",
    tabs: [
      { href: "/admin/posts", label: "文章", permission: "posts:write" },
      { href: "/admin/cases", label: "實戰案例", permission: "posts:write" },
      {
        label: "固定頁面",
        pages: [{ href: "/admin/pages", label: "固定頁面", permission: PAGE_DRAFT_PERMISSIONS }, ...FIXED_PAGES],
      },
      { href: "/admin/categories", label: "分類", permission: "categories:manage" },
      { href: "/admin/tags", label: "標籤", permission: "tags:manage" },
      { href: "/admin/cases/industries", label: "產業", permission: "settings:manage" },
      { href: "/admin/import-export", label: "匯入匯出", permission: "posts:write" },
    ],
  },
  {
    label: "媒體庫",
    icon: "media",
    tabs: [{ href: "/admin/media", label: "媒體庫", permission: "uploads:write" }],
  },
  {
    label: "外觀與首頁",
    icon: "appearance",
    tabs: [{ href: "/admin/appearance", label: "外觀與首頁", permission: PAGE_DRAFT_PERMISSIONS }],
  },
  {
    label: "行銷工具箱",
    icon: "tools",
    tabs: [{ href: "/admin/tools", label: "行銷工具箱", permission: "posts:write" }],
  },
  {
    label: "聯絡與名單",
    icon: "contacts",
    tabs: [
      { label: "合作聯絡", pages: INQUIRY_PAGES },
      { href: "/admin/subscribers", label: "電子報", permission: "subscribers:view" },
    ],
  },
  {
    label: "站點設定",
    icon: "settings",
    tabs: [
      { href: "/admin/settings", label: "品牌與 SEO", permission: "settings:manage" },
      { href: "/admin/users", label: "使用者", permission: "users:manage" },
      { href: "/admin/roles", label: "角色權限", permission: "roles:manage" },
    ],
  },
];

function allowedPages(pages: PageDefinition[], permissions: string[]) {
  return pages.filter(({ permission }) => [permission].flat().some((key) => permissions.includes(key)));
}

/** 「合作聯絡」底下依權限可切換的頁面。 */
export const inquiryTabs = (permissions: string[]) => allowedPages(INQUIRY_PAGES, permissions);

/** 「固定頁面」清單依各頁的編輯權限列出的頁面。 */
export const fixedPages = (permissions: string[]) => allowedPages(FIXED_PAGES, permissions);

/** 由伺服器 session 的權限快照建立可序列化的選單與頁籤；整組沒有權限就不列出。 */
export function buildAdminNavigation(permissions: string[], unreadInquiries?: number | null): AdminNavigationSection[] {
  return SECTIONS.flatMap(({ label, icon, tabs: definitions }) => {
    const tabs = definitions.flatMap((tab): AdminNavigationTab[] => {
      const pages = allowedPages("pages" in tab ? tab.pages : [tab], permissions);
      return pages.length > 0 ? [{ href: pages[0].href, label: tab.label, paths: pages.map(({ href }) => href) }] : [];
    });
    if (tabs.length === 0) return [];
    return [{ label, icon, href: tabs[0].href, tabs, ...(icon === "contacts" && unreadInquiries ? { unread: unreadInquiries } : {}) }];
  });
}

/** 目前網址所屬的選單與頁籤；路徑重疊時取最長的（`/admin/cases/industries` 屬於「產業」而非「實戰案例」）。 */
export function findCurrentTab(sections: AdminNavigationSection[], pathname: string) {
  // 所有後台網址都以 /admin 開頭，總覽只比對完全相同的網址
  const matches = (path: string) => pathname === path || (path !== "/admin" && pathname.startsWith(`${path}/`));
  return sections
    .flatMap((section) => section.tabs.flatMap((tab) => tab.paths.filter(matches).map((path) => ({ section, tab, path }))))
    .sort((a, b) => b.path.length - a.path.length)[0];
}
