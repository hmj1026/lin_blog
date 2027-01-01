import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { aboutContentSchema, siteSettingSchema } from "@/lib/validations/site-setting.schema";
import { AUDIT_ACTIONS, actionsOfLevel, auditLevelOf, describeAuditEvent, isAuditAction } from "@/modules/audit/domain/audit-actions";
import { auditTargetOf, isAuditResourceType } from "@/modules/audit/domain/audit-resources";
import { POST_CHANGE_LABELS } from "@/modules/posts/client";
import { sanitizeAuditSummary } from "@/modules/audit/domain/audit-summary";

const HIGH = [
  "audit.exported", "auth.login_failed_repeatedly", "inquiry.exported",
  "newsletter.batch_resume", "newsletter.batch_start", "newsletter.subscription_erased", "newsletter.subscriptions_exported",
  "posts.batch_delete", "posts.import_overwrite",
  "role.created", "role.deleted", "role.restored", "role.reverted", "role.updated",
  "user.created", "user.disabled", "user.restored", "user.reverted", "user.updated",
];
const LOW = [
  "auth.login_succeeded",
  "industry.created", "industry.reordered", "industry.updated",
  "inquiry.notification_resent", "inquiry.updated",
  "inquiry_type.created", "inquiry_type.reordered", "inquiry_type.updated",
  "media.updated",
  "newsletter.backfill_preview_created", "newsletter.batch_cancel", "newsletter.batch_pause",
  "newsletter.delivery_closed", "newsletter.delivery_retry_requested", "newsletter.test_requested",
  "post.changes_published",
];
const MEDIUM = [
  "analytics.advice_rules_updated", "appearance.homepage_updated", "appearance.layout_changed",
  "category.deleted", "category.merge_undone", "category.merged", "category.restored",
  "industry.deleted", "industry.restored",
  "inquiry.deleted", "inquiry.restored", "inquiry.settings_updated", "inquiry_type.deleted", "inquiry_type.restored",
  "media.deleted", "media.restored", "newsletter.settings_updated", "page.collaboration_updated", "page.services_updated",
  "post.deleted", "post.published", "post.restored", "post.scheduled", "post.slug_changed", "post.unpublished",
  "posts.batch_draft", "posts.batch_publish",
  "revision.restored", "settings.about_updated", "settings.updated",
  "tag.deleted", "tag.merge_undone", "tag.merged", "tag.restored",
  "tool.created", "tool.updated", "tool.published", "tool.unpublished", "tool.deleted",
];

const SRC = path.resolve(__dirname, "../../../../src");
const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file))
  .map((file) => ({ file, text: readFileSync(path.join(SRC, file), "utf8") }));

describe("動作對照表", () => {
  it.each([["high", HIGH], ["medium", MEDIUM], ["low", LOW]] as const)("%s 等級的動作", (level, actions) => {
    expect(Object.keys(AUDIT_ACTIONS).filter((action) => auditLevelOf(action) === level).sort()).toEqual([...actions].sort());
  });

  it("等級對應的動作清單與單筆判定相同；中等級不列舉，才能包含未登錄的動作", () => {
    expect([...actionsOfLevel("high")].sort()).toEqual([...HIGH].sort());
    expect([...actionsOfLevel("low")].sort()).toEqual([...LOW].sort());
  });

  it.each(Object.keys(AUDIT_ACTIONS))("%s 有不含程式代號的中文描述", (action) => {
    const text = describeAuditEvent({ action, summary: {} });
    expect(text).toMatch(/\p{Script=Han}/u);
    expect(text).not.toContain(action);
  });

  it.each(["user.role_changed", "constructor", "toString"])("未登錄的 %s 視為中，顯示通用描述與原始代號", (action) => {
    expect(isAuditAction(action)).toBe(false);
    expect(auditLevelOf(action)).toBe("medium");
    expect(describeAuditEvent({ action, summary: {} })).toBe(`其他操作（${action}）`);
  });

  it("程式中寫出的動作都已登錄，也沒有以型別轉換繞過檢查", () => {
    const written = sources
      .filter(({ text }) => /recordAuditEvent|writeAuditEventSafely|auditedCsvExport|auditInquiryType|recordPostChanges/.test(text))
      .flatMap(({ text }) => [...text.matchAll(/(?:\baction(?::|\s=)\s*|(?:auditInquiryType|changed|audit)\()"([a-z_]+\.[a-z_]+)"/g)].map(([, action]) => action));
    expect(written.length).toBeGreaterThan(40);
    expect([...new Set(written)].filter((action) => !isAuditAction(action))).toEqual([]);
    expect(sources.filter(({ text }) => /as AuditAction\b/.test(text)).map(({ file }) => file)).toEqual([]);
  });
});

describe("描述", () => {
  it.each([
    ["user.updated", { changedFields: ["roleId", "password"] }, "修改使用者：角色、密碼"],
    ["posts.batch_delete", { affectedCount: 3 }, "批次刪除文章或案例，共 3 筆"],
    // 角色的數量是權限數，不是影響筆數
    ["role.updated", { changedFields: ["permissions"], affectedCount: 8 }, "修改角色：權限"],
    ["post.published", { scope: "CASE" }, "發布案例"],
    ["post.published", { scope: "ARTICLE" }, "發布文章"],
    ["post.published", {}, "發布文章或案例"],
    ["post.changes_published", { scope: "CASE", changedFields: ["title", "metrics", "categoryIds"] }, "發布案例的變更：標題、成果指標、分類"],
    ["post.unpublished", { scope: "ARTICLE", fromStatus: "SCHEDULED", toStatus: "DRAFT" }, "取消文章排程"],
    ["post.unpublished", { scope: "ARTICLE", fromStatus: "PUBLISHED", toStatus: "DRAFT" }, "下架文章"],
    ["settings.updated", { changedFields: ["siteName", "siteTagline", "contactEmail", "copyrightText", "heroTitle", "heroBadge"] },
      "修改站點設定：站點名稱、站點標語、聯絡信箱、版權文字、Hero 主標題等 6 項"],
    ["appearance.layout_changed", { fromLayout: "NOTEBOOK", toLayout: "EDITORIAL" }, "切換版型：筆記風 → 編輯風"],
    ["appearance.homepage_updated", { changedFields: ["placements"], placementKeys: ["life", "blog-header", "service:abc"] },
      "發布首頁設定：版面圖片（生活靈感區塊、文章總覽頁首、服務圖片）"],
    ["revision.restored", { scope: "tool" }, "還原工具的變更紀錄"],
    ["revision.restored", { changedFields: ["placements"], placementKeys: ["cta"] }, "還原變更紀錄：版面圖片（合作區塊）"],
  ])("%s %j", (action, summary, expected) => {
    expect(describeAuditEvent({ action, summary })).toBe(expected);
  });

  it("可記錄的設定欄位都有中文名稱", () => {
    const fields = [
      ...Object.keys(siteSettingSchema.shape), ...Object.keys(aboutContentSchema.shape),
      "email", "name", "key", "roleId", "password", "status", "permissions", "visibility", "navigation", "metadata",
      "note", "slug", "hint", "enabled", "sortOrder", "showContactForm", "contactSuccessMessage",
      "inquiryNotifyEnabled", "inquiryNotifyEmail", "trafficAdviceRules", "altText", "caption",
    ];
    const unnamed = fields.filter((field) => {
      const summary = sanitizeAuditSummary({ changedFields: [field] });
      return describeAuditEvent({ action: "settings.updated", summary }).includes("其他欄位");
    });
    expect(unnamed).toEqual([]);
  });
});

it("發布變更的摘要只留欄位名稱", () => {
  const summary = sanitizeAuditSummary(
    { scope: "CASE", changedFields: ["metrics", "brandName", "營收 +999"], metrics: "+999", title: "機密標題" }, "post.changes_published",
  );
  expect(summary).toEqual({ scope: "CASE", changedFields: ["metrics", "brandName"] });
});

it("發布變更時所有欄位都改過也不會少列", () => {
  const changedFields = Object.keys(POST_CHANGE_LABELS);
  expect(sanitizeAuditSummary({ changedFields }, "post.changes_published")).toEqual({ changedFields });
});

describe("對象", () => {
  const event = (resourceType: string, resourceId = "id-1", patch: { action?: string; summary?: object } = {}) =>
    ({ action: "settings.updated", summary: {}, resourceType, resourceId, ...patch }) as Parameters<typeof auditTargetOf>[0];

  it.each([
    ["工具", event("tool"), { name: "清單" }, { label: "工具「清單」", href: "/admin/tools/id-1" }],
    ["已刪除的工具", event("tool"), { name: "清單", deleted: true }, { label: "工具「清單（已刪除）」" }],
    ["文章", event("post"), { name: "標題", kind: "ARTICLE" }, { label: "文章「標題」", href: "/admin/posts/id-1" }],
    ["案例", event("post"), { name: "標題", kind: "CASE" }, { label: "案例「標題」", href: "/admin/cases/id-1" }],
    ["永久刪除或查不到的文章", event("post"), undefined, { label: "文章與案例" }],
    ["垃圾桶中的文章", event("post"), { name: "標題", kind: "ARTICLE", deleted: true }, { label: "文章「標題（已刪除）」" }],
    ["垃圾桶中的案例", event("post"), { name: "標題", kind: "CASE", deleted: true }, { label: "案例「標題（已刪除）」" }],
    ["已刪除的分類", event("category"), { name: "行銷", deleted: true }, { label: "分類「行銷（已刪除）」" }],
    ["已刪除的合作聯絡", event("contact-inquiry"), { deleted: true }, { label: "合作聯絡（已刪除）" }],
    ["已停用的帳號", event("user"), { name: "小星", deleted: true }, { label: "使用者「小星（已停用）」" }],
    ["不顯示訪客稱呼的合作聯絡", event("contact-inquiry"), {}, { label: "合作聯絡", href: "/admin/inquiries/id-1" }],
    ["站點設定", event("site-settings", "default"), undefined, { label: "站點設定", href: "/admin/settings" }],
    ["關於我", event("site-settings", "default", { action: "settings.about_updated" }), undefined, { label: "關於我", href: "/admin/about" }],
    ["還原的關於我", event("site-settings", "default", { action: "revision.restored", summary: { scope: "about" } }), undefined, { label: "關於我", href: "/admin/about" }],
    ["不明帳號", event("user", "unknown-account"), undefined, { label: "不明帳號" }],
    ["不認得的類型", event("legacy-thing"), undefined, { label: "其他內容" }],
  ])("%s", (_name, input, found, expected) => {
    const permissions = ["posts:write", "categories:manage", "users:manage", "inquiries:manage", "settings:manage"];
    expect(auditTargetOf(input, found, permissions)).toEqual(expected);
  });

  it("沒有該頁權限時不提供連結與名稱", () => {
    expect(auditTargetOf(event("post"), { name: "未公開標題", kind: "ARTICLE" }, ["audit:view"])).toEqual({ label: "文章與案例" });
    expect(auditTargetOf(event("site-settings", "default"), undefined, ["audit:view"])).toEqual({ label: "站點設定" });
  });

  it("內容類型以登錄的為準", () => {
    expect(isAuditResourceType("post")).toBe(true);
    expect(isAuditResourceType("constructor")).toBe(false);
  });
});
