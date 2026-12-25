import { describe, expect, it } from "vitest";

import { buildAdminNavigation, inquiryTabs, taxonomyTabs } from "@/lib/admin-navigation";

const ALL = [
  "admin:access", "posts:write", "categories:manage", "tags:manage", "uploads:write", "settings:manage",
  "subscribers:view", "analytics:view", "users:manage", "roles:manage", "audit:view",
];
const build = (permissions: string[], options: { showAbout?: boolean } = {}) =>
  buildAdminNavigation({ permissions, showAbout: false, ...options });
const hrefs = (permissions: string[]) => build(permissions).flatMap((group) => group.items).map((item) => item.href);

describe("buildAdminNavigation", () => {
  it("管理者看到兩組選單，順序依業主規格", () => {
    expect(build(ALL).map((group) => [group.label, group.items.map((item) => item.label)])).toEqual([
      ["工作台", ["儀表板", "文章", "實戰案例", "分類與標籤","媒體庫", "關於我", "合作聯絡", "電子報", "外觀與首頁", "站點設定"]],
      ["系統管理", ["使用者", "角色權限", "活動紀錄"]],
    ]);
  });

  it("編輯者看不到系統管理", () => {
    const groups = build(["admin:access", "posts:write", "categories:manage", "tags:manage", "uploads:write"]);
    expect(groups.map((group) => group.label)).toEqual(["工作台"]);
    expect(groups[0].items.map((item) => item.href)).toEqual([
      "/admin", "/admin/posts", "/admin/cases", "/admin/categories", "/admin/media",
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

  it.each([
    [["settings:manage", "inquiries:manage"], "/admin/inquiries"],
    [["inquiries:manage"], "/admin/inquiries"],
    [["settings:manage"], "/admin/collaboration"],
  ])("合作聯絡是緊接關於我（或媒體庫）的單一入口，%j 連到 %s", (permissions, href) => {
    const items = build(permissions)[0].items;
    const entries = items.filter((item) => item.label === "合作聯絡" || item.label === "合作邀約");

    expect(entries).toEqual([{ href, label: "合作聯絡", activePaths: ["/admin/inquiries", "/admin/collaboration"] }]);
  });

  it("沒有任一權限時不顯示合作聯絡", () => {
    expect(build(["admin:access", "pages:draft", "exports:download"])[0].items.map((item) => item.label)).not.toContain("合作聯絡");
  });

  it("分頁只列出有權限的部分", () => {
    expect(inquiryTabs(["inquiries:manage"]).map((tab) => tab.href)).toEqual(["/admin/inquiries"]);
    expect(inquiryTabs(["settings:manage"]).map((tab) => tab.label)).toEqual(["表單設定", "邀約類型", "合作邀約頁面"]);
    expect(inquiryTabs(["inquiries:manage", "settings:manage"])).toHaveLength(4);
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
