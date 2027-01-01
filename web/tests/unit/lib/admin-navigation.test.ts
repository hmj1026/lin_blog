import { describe, expect, it } from "vitest";

import { buildAdminNavigation, findCurrentTab, fixedPages, inquiryTabs } from "@/lib/admin-navigation";

const EDITOR = [
  "admin:access", "posts:write", "uploads:write", "analytics:view", "categories:manage", "tags:manage", "pages:draft",
];
const ADMIN = [
  ...EDITOR, "settings:manage", "users:manage", "roles:manage", "subscribers:view", "audit:view", "inquiries:manage",
];
/** 每個選單的名稱、連結與頁籤。 */
const outline = (permissions: string[]) =>
  buildAdminNavigation(permissions).map(({ label, href, tabs }) => [label, href, tabs.map((tab) => tab.label)]);

describe("後台選單與頁籤", () => {
  it.each([
    ["管理者", ADMIN, [
      ["儀表板", "/admin", ["總覽", "流量分析", "活動紀錄"]],
      ["內容管理", "/admin/posts", ["文章", "實戰案例", "固定頁面", "分類", "標籤", "產業", "匯入匯出"]],
      ["媒體庫", "/admin/media", ["媒體庫"]],
      ["外觀與首頁", "/admin/appearance", ["外觀與首頁"]],
      ["行銷工具箱", "/admin/tools", ["行銷工具箱"]],
      ["聯絡與名單", "/admin/inquiries", ["合作聯絡", "電子報"]],
      ["站點設定", "/admin/settings", ["品牌與 SEO", "使用者", "角色權限"]],
    ]],
    ["編輯", EDITOR, [
      ["儀表板", "/admin", ["總覽", "流量分析"]],
      ["內容管理", "/admin/posts", ["文章", "實戰案例", "固定頁面", "分類", "標籤", "匯入匯出"]],
      ["媒體庫", "/admin/media", ["媒體庫"]],
      ["外觀與首頁", "/admin/appearance", ["外觀與首頁"]],
      ["行銷工具箱", "/admin/tools", ["行銷工具箱"]],
    ]],
    ["只有統計", ["admin:access", "analytics:view"], [["儀表板", "/admin", ["總覽", "流量分析"]]]],
    ["只有聯絡", ["admin:access", "inquiries:manage"], [
      ["儀表板", "/admin", ["總覽"]],
      ["聯絡與名單", "/admin/inquiries", ["合作聯絡"]],
    ]],
    ["只有電子報", ["admin:access", "subscribers:view"], [
      ["儀表板", "/admin", ["總覽"]],
      ["聯絡與名單", "/admin/subscribers", ["電子報"]],
    ]],
    ["只有文章", ["admin:access", "posts:write"], [
      ["儀表板", "/admin", ["總覽"]],
      ["內容管理", "/admin/posts", ["文章", "實戰案例", "匯入匯出"]],
      ["行銷工具箱", "/admin/tools", ["行銷工具箱"]],
    ]],
    ["只有標籤與使用者", ["admin:access", "tags:manage", "users:manage"], [
      ["儀表板", "/admin", ["總覽"]],
      ["內容管理", "/admin/tags", ["標籤"]],
      ["站點設定", "/admin/users", ["使用者"]],
    ]],
  ])("%s只看到有權限的選單與頁籤，選單連到第一個可用頁籤", (_role, permissions, expected) => {
    expect(outline(permissions)).toEqual(expected);
  });

  it("只能改站點設定、不能處理聯絡的人，合作聯絡連到表單設定", () => {
    const contacts = buildAdminNavigation(["admin:access", "settings:manage"]).find(({ label }) => label === "聯絡與名單");
    expect(contacts).toMatchObject({ href: "/admin/inquiries/settings", tabs: [{ label: "合作聯絡" }] });
  });

  it("未讀筆數只放在聯絡與名單；沒有未讀或沒有數字時不顯示", () => {
    const unread = (count?: number | null) => buildAdminNavigation(ADMIN, count).filter((section) => section.unread);
    expect(unread(3)).toMatchObject([{ label: "聯絡與名單", unread: 3 }]);
    expect(unread(0)).toEqual([]);
    expect(unread(null)).toEqual([]);
  });
});

describe("目前位置", () => {
  it.each([
    ["/admin", "儀表板", "總覽"],
    ["/admin/analytics/posts/1", "儀表板", "流量分析"],
    ["/admin/audit", "儀表板", "活動紀錄"],
    ["/admin/posts/new", "內容管理", "文章"],
    ["/admin/cases/new", "內容管理", "實戰案例"],
    ["/admin/cases/industries", "內容管理", "產業"],
    ["/admin/pages", "內容管理", "固定頁面"],
    ["/admin/about", "內容管理", "固定頁面"],
    ["/admin/collaboration", "內容管理", "固定頁面"],
    ["/admin/inquiries/types", "聯絡與名單", "合作聯絡"],
    ["/admin/inquiries/i1", "聯絡與名單", "合作聯絡"],
    ["/admin/roles", "站點設定", "角色權限"],
  ])("%s 屬於「%s」的「%s」", (pathname, section, tab) => {
    const current = findCurrentTab(buildAdminNavigation(ADMIN), pathname);
    expect([current?.section.label, current?.tab.label]).toEqual([section, tab]);
  });

  it.each(["/admin/postscript", "/admin/cases-archive", "/admin/unknown"])("%s 只是開頭相同，不標示任何項目", (pathname) => {
    expect(findCurrentTab(buildAdminNavigation(ADMIN), pathname)).toBeUndefined();
  });
});

describe("頁面內的切換", () => {
  it("合作聯絡只列出有權限的頁面，不含合作邀約", () => {
    expect(inquiryTabs(["inquiries:manage"]).map((tab) => tab.label)).toEqual(["收件"]);
    expect(inquiryTabs(["settings:manage"]).map((tab) => tab.label)).toEqual(["表單設定", "邀約類型"]);
  });

  it("固定頁面依各頁的編輯權限列出", () => {
    for (const permission of ["pages:draft", "settings:manage"]) {
      expect(fixedPages([permission]).map((page) => page.href), permission).toEqual(["/admin/about", "/admin/services", "/admin/collaboration"]);
    }
    expect(fixedPages(["posts:write"])).toEqual([]);
  });
});
