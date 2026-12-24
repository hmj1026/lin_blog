import { describe, expect, it } from "vitest";

import { buildAdminNavigation, taxonomyTabs } from "@/lib/admin-navigation";

const ALL = [
  "admin:access", "posts:write", "categories:manage", "tags:manage", "uploads:write", "settings:manage",
  "subscribers:view", "analytics:view", "users:manage", "roles:manage", "audit:view",
];
const build = (permissions: string[], options: { showAbout?: boolean; showCollaboration?: boolean } = {}) =>
  buildAdminNavigation({ permissions, showAbout: false, ...options });
const hrefs = (permissions: string[]) => build(permissions).flatMap((group) => group.items).map((item) => item.href);

describe("buildAdminNavigation", () => {
  it("管理者看到兩組選單，順序依業主規格", () => {
    expect(build(ALL).map((group) => [group.label, group.items.map((item) => item.label)])).toEqual([
      ["工作台", ["儀表板", "文章", "分類與標籤", "媒體庫", "關於我", "合作邀約", "訂閱者名單", "外觀與首頁", "站點設定"]],
      ["系統管理", ["使用者", "角色權限", "活動紀錄"]],
    ]);
  });

  it("編輯者看不到系統管理", () => {
    const groups = build(["admin:access", "posts:write", "categories:manage", "tags:manage", "uploads:write"]);
    expect(groups.map((group) => group.label)).toEqual(["工作台"]);
    expect(groups[0].items.map((item) => item.href)).toEqual([
      "/admin", "/admin/posts", "/admin/categories", "/admin/media",
    ]);
  });

  it("匯入匯出與文章統計由文章項目涵蓋，不另列選單", () => {
    expect(hrefs(ALL)).not.toContain("/admin/import-export");
    expect(hrefs(ALL)).not.toContain("/admin/analytics/posts");
    expect(build(ALL)[0].items.find((item) => item.href === "/admin/posts")?.activePaths)
      .toEqual(["/admin/posts", "/admin/import-export", "/admin/analytics"]);
  });

  it("只有統計權限時只顯示儀表板，由儀表板進入統計", () => {
    expect(hrefs(["admin:access", "analytics:view"])).toEqual(["/admin"]);
  });

  it("分類與標籤連到第一個有權限的頁面", () => {
    expect(hrefs(["categories:manage", "tags:manage"])).toEqual(["/admin/categories"]);
    expect(hrefs(["tags:manage"])).toEqual(["/admin/tags"]);
  });

  it("關於我未公開時仍顯示並標示狀態", () => {
    expect(build(["pages:draft"])[0].items.map((item) => item.href)).toEqual(["/admin/about", "/admin/appearance"]);
    const about = build(["settings:manage"])[0].items.find((item) => item.href === "/admin/about");
    expect(about).toMatchObject({ label: "關於我", statusLabel: "前台未啟用" });
  });

  it.each([true, false])("合作邀約緊接關於我並獨立顯示發布狀態 %s", (showCollaboration) => {
    const { items } = build(["settings:manage"], { showAbout: !showCollaboration, showCollaboration })[0];
    expect(items[items.findIndex((item) => item.href === "/admin/about") + 1]).toMatchObject({
      href: "/admin/collaboration", label: "合作邀約", statusLabel: showCollaboration ? "前台已啟用" : "前台未啟用",
    });
  });

  it("只在具 audit:view 時顯示活動紀錄入口", () => {
    expect(hrefs(["admin:access", "users:manage"])).not.toContain("/admin/audit");
    expect(hrefs(["admin:access", "audit:view"])).toContain("/admin/audit");
  });
});

it("頁籤只列出有權限的分類或標籤頁", () => {
  expect(taxonomyTabs(["categories:manage", "tags:manage"]).map((tab) => tab.label)).toEqual(["分類", "標籤"]);
  expect(taxonomyTabs(["tags:manage"]).map((tab) => tab.href)).toEqual(["/admin/tags"]);
});
