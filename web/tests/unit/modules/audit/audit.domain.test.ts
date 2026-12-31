import { describe, expect, it } from "vitest";
import { sanitizeAuditSummary } from "@/modules/audit/domain/audit-summary";

describe("sanitizeAuditSummary", () => {
  it("保留版型切換的前後值", () => {
    const summary = { fromLayout: "CLASSIC", toLayout: "EDITORIAL" };
    expect(sanitizeAuditSummary(summary)).toEqual(summary);
  });

  it("只保留允許的非敏感摘要欄位與安全的變更欄位名稱", () => {
    expect(sanitizeAuditSummary({
      changedFields: ["roleId", "status", "password", "token", "content"],
      fromRoleId: "editor-role",
      toRoleId: "admin-role",
      password: "secret",
      token: "secret-token",
      content: "完整文章內容",
      email: "private@example.com",
    })).toEqual({
      // "password" 是允許的欄位「名稱」（僅記錄密碼曾被重設的事實）；密碼值本身仍被剔除。
      changedFields: ["roleId", "status", "password"],
      fromRoleId: "editor-role",
      toRoleId: "admin-role",
    });
  });

  it("允許站點設定欄位名，仍拒絕 token 與 content", () => {
    expect(sanitizeAuditSummary({
      changedFields: ["siteName", "showBlogLink", "aboutContent", "token", "content"],
    })).toEqual({
      changedFields: ["siteName", "showBlogLink", "aboutContent"],
    });
  });

  it("限制字串、陣列與數值摘要的大小", () => {
    expect(sanitizeAuditSummary({
      scope: "x".repeat(500),
      affectedCount: 12,
      referenceIds: Array.from({ length: 130 }, (_, index) => `id-${index}`),
    })).toEqual({
      scope: "x".repeat(200),
      affectedCount: 12,
      referenceIds: Array.from({ length: 100 }, (_, index) => `id-${index}`),
    });
  });
});

it("首頁稽核只允許首頁欄位", () => {
  expect(sanitizeAuditSummary({ changedFields: ["name", "navItems", "sections", "showAbout"] }, "appearance.homepage_updated"))
    .toEqual({ changedFields: ["navItems", "sections", "showAbout"] });
});

it("稽核保留作者與品牌欄位名稱，排除名稱、頭銜及圖片網址的值", () => {
  const fields = { authorName: "小星", authorTitle: "主編", authorAvatar: "/a.jpg", brandLogo: "/b.jpg" };
  expect(sanitizeAuditSummary({ ...fields, changedFields: Object.keys(fields) })).toEqual({
    changedFields: ["authorName", "authorTitle", "authorAvatar", "brandLogo"],
  });
});
