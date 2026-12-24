import { PAGE_DRAFT_PERMISSIONS } from "@/modules/page-drafts/client";

export type AdminNavigationItem = {
  href: string;
  label: string;
  statusLabel?: string;
  /** 這些路徑底下都視為目前項目；未提供時只比對 href。 */
  activePaths?: string[];
};

export type AdminNavigationGroup = {
  label: string;
  items: AdminNavigationItem[];
};

type NavigationDefinition = AdminNavigationItem & {
  /** 多個權限代表具有任一項即顯示。 */
  permission: string | string[];
  statusKey?: "about" | "collaboration";
};

const TAXONOMY_TABS = [
  { href: "/admin/categories", label: "分類", permission: "categories:manage" },
  { href: "/admin/tags", label: "標籤", permission: "tags:manage" },
];

/** 分類與標籤共用一個選單項目，依權限列出可切換的頁面。 */
export function taxonomyTabs(permissions: string[]): Array<{ href: string; label: string }> {
  return TAXONOMY_TABS.filter((tab) => permissions.includes(tab.permission)).map(({ href, label }) => ({ href, label }));
}

const TAXONOMY_PLACEHOLDER = "taxonomy";

const navigationDefinitions: Array<{ label: string; items: NavigationDefinition[] }> = [
  {
    label: "工作台",
    items: [
      { href: "/admin", label: "儀表板", permission: "admin:access" },
      {
        href: "/admin/posts",
        label: "文章",
        permission: "posts:write",
        activePaths: ["/admin/posts", "/admin/import-export", "/admin/analytics"],
      },
      { href: TAXONOMY_PLACEHOLDER, label: "分類與標籤", permission: TAXONOMY_PLACEHOLDER },
      { href: "/admin/media", label: "媒體庫", permission: "uploads:write" },
      { href: "/admin/about", label: "關於我", permission: PAGE_DRAFT_PERMISSIONS, statusKey: "about" },
      { href: "/admin/collaboration", label: "合作邀約", permission: "settings:manage", statusKey: "collaboration" },
      { href: "/admin/subscribers", label: "訂閱者名單", permission: "subscribers:view" },
      { href: "/admin/appearance", label: "外觀與首頁", permission: PAGE_DRAFT_PERMISSIONS },
      { href: "/admin/settings", label: "站點設定", permission: "settings:manage" },
    ],
  },
  {
    label: "系統管理",
    items: [
      { href: "/admin/users", label: "使用者", permission: "users:manage" },
      { href: "/admin/roles", label: "角色權限", permission: "roles:manage" },
      { href: "/admin/audit", label: "活動紀錄", permission: "audit:view" },
    ],
  },
];

/** 由伺服器 session 的權限快照建立可序列化的後台導覽 DTO。 */
export function buildAdminNavigation({
  permissions,
  showAbout,
  showCollaboration = false,
}: {
  permissions: string[];
  showAbout: boolean;
  showCollaboration?: boolean;
}): AdminNavigationGroup[] {
  const published = { about: showAbout, collaboration: showCollaboration };
  const permissionSet = new Set(permissions);
  const tabs = taxonomyTabs(permissions);

  return navigationDefinitions.flatMap((group) => {
    const items = group.items.flatMap((item): AdminNavigationItem[] => {
      if (item.href === TAXONOMY_PLACEHOLDER) {
        return tabs.length > 0
          ? [{ href: tabs[0].href, label: item.label, activePaths: tabs.map((tab) => tab.href) }]
          : [];
      }
      if (![item.permission].flat().some((key) => permissionSet.has(key))) return [];
      return [{
        href: item.href,
        label: item.label,
        ...(item.activePaths ? { activePaths: item.activePaths } : {}),
        ...(item.statusKey
          ? { statusLabel: published[item.statusKey] ? "前台已啟用" : "前台未啟用" }
          : {}),
      }];
    });

    return items.length > 0 ? [{ label: group.label, items }] : [];
  });
}
