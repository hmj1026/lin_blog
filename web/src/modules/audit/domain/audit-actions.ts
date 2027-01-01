import { POST_CHANGE_LABELS } from "@/modules/posts/client";
import { REVISION_FIELD_LABELS } from "@/modules/revisions/fields";
import { isSiteLayout, placementLabel, SITE_LAYOUT_REGISTRY } from "@/modules/site-appearance/client";
import type { AuditSummary } from "./audit-summary";

export const AUDIT_LEVELS = ["high", "medium", "low"] as const;
export type AuditLevel = (typeof AUDIT_LEVELS)[number];
export const AUDIT_LEVEL_LABELS: Record<AuditLevel, string> = { high: "高", medium: "中", low: "低" };

type ActionEntry = {
  level: AuditLevel;
  /** 白話描述；依摘要而不同時用函式。 */
  text: string | ((summary: AuditSummary) => string);
  /** 摘要的數量代表影響筆數；角色的數量是權限數，不列出。 */
  counted?: true;
};

const high = (text: ActionEntry["text"], counted?: true): ActionEntry => ({ level: "high", text, counted });
const medium = (text: ActionEntry["text"], counted?: true): ActionEntry => ({ level: "medium", text, counted });
const low = (text: ActionEntry["text"], counted?: true): ActionEntry => ({ level: "low", text, counted });

/** 文章與案例共用動作，以摘要的內容類型區分；較早的紀錄沒有類型。 */
const post = ({ scope }: AuditSummary) => (scope === "CASE" ? "案例" : scope === "ARTICLE" ? "文章" : "文章或案例");

const layoutName = (key: unknown) => (
  typeof key === "string" && isSiteLayout(key) ? SITE_LAYOUT_REGISTRY[key].label : String(key)
);

/**
 * 所有可寫入的動作及其風險等級與描述，也是等級的唯一來源。
 * 等級只由動作決定，才能轉成資料庫條件；同一操作需要不同等級時使用不同動作。
 */
export const AUDIT_ACTIONS = {
  "analytics.advice_rules_updated": medium("修改流量建議規則"),
  "appearance.homepage_updated": medium("發布首頁設定"),
  "appearance.layout_changed": medium(({ fromLayout, toLayout }) => (
    fromLayout && toLayout ? `切換版型：${layoutName(fromLayout)} → ${layoutName(toLayout)}` : "切換版型"
  )),
  "audit.exported": high("匯出活動紀錄", true),
  "auth.login_failed_repeatedly": high(({ affectedCount }) => `連續登入失敗${typeof affectedCount === "number" ? ` ${affectedCount} 次` : ""}`),
  "auth.login_succeeded": low("登入成功"),
  "category.deleted": medium("刪除分類"),
  "category.merge_undone": medium("撤銷合併分類", true),
  "category.merged": medium("合併分類", true),
  "category.restored": medium("還原分類"),
  "industry.created": low("新增產業"),
  "industry.deleted": medium("刪除產業"),
  "industry.reordered": low("調整產業順序"),
  "industry.restored": medium("還原產業"),
  "industry.updated": low("修改產業"),
  "inquiry.deleted": medium("刪除合作聯絡"),
  "inquiry.exported": high("匯出合作聯絡", true),
  "inquiry.notification_resent": low("重寄合作聯絡通知"),
  "inquiry.restored": medium("還原合作聯絡"),
  "inquiry.settings_updated": medium("修改聯絡表單設定"),
  "inquiry.updated": low("更新合作聯絡"),
  "inquiry_type.created": low("新增邀約類型"),
  "inquiry_type.deleted": medium("刪除邀約類型"),
  "inquiry_type.reordered": low("調整邀約類型順序"),
  "inquiry_type.restored": medium("還原邀約類型"),
  "inquiry_type.updated": low("修改邀約類型"),
  "media.deleted": medium("刪除媒體"),
  "media.restored": medium("還原媒體"),
  "media.updated": low("修改媒體資料"),
  "newsletter.backfill_preview_created": low("建立補寄預覽"),
  "newsletter.batch_cancel": low("取消補寄批次"),
  "newsletter.batch_pause": low("暫停補寄批次"),
  "newsletter.batch_resume": high("恢復補寄批次"),
  "newsletter.batch_start": high("開始補寄批次"),
  "newsletter.delivery_closed": low("將寄送工作結案"),
  "newsletter.delivery_retry_requested": low("重試寄送"),
  "newsletter.settings_updated": medium("修改電子報設定"),
  "newsletter.subscription_erased": high("永久刪除訂閱者個資", true),
  "newsletter.subscriptions_exported": high("匯出訂閱者名單", true),
  "newsletter.test_requested": low("寄送測試信"),
  "page.collaboration_updated": medium("修改合作邀約頁面"),
  "page.services_updated": medium("發布服務項目頁面"),
  "post.changes_published": low((summary) => `發布${post(summary)}的變更`),
  "post.deleted": medium("刪除文章或案例"),
  "post.published": medium((summary) => `發布${post(summary)}`),
  "post.restored": medium("還原文章或案例"),
  "post.scheduled": medium((summary) => `排程發布${post(summary)}`),
  "post.slug_changed": medium((summary) => `修改${post(summary)}網址`),
  "post.unpublished": medium((summary) => (summary.fromStatus === "SCHEDULED" ? `取消${post(summary)}排程` : `下架${post(summary)}`)),
  "posts.batch_delete": high("批次刪除文章或案例", true),
  "posts.batch_draft": medium("批次下架文章或案例", true),
  "posts.batch_publish": medium("批次發布文章或案例", true),
  "posts.import_overwrite": high("匯入並覆寫文章或案例", true),
  "revision.restored": medium((summary) => summary.scope === "tool" ? "還原工具的變更紀錄" : "還原變更紀錄"),
  "role.created": high("新增角色"),
  "role.deleted": high("刪除角色"),
  "role.restored": high("復原角色"),
  "role.reverted": high("還原角色的變更紀錄"),
  "role.updated": high("修改角色"),
  "settings.about_updated": medium("發布關於我"),
  "settings.updated": medium("修改站點設定"),
  "tag.deleted": medium("刪除標籤"),
  "tag.merge_undone": medium("撤銷合併標籤", true),
  "tag.merged": medium("合併標籤", true),
  "tag.restored": medium("還原標籤"),
  "tool.created": medium("新增工具"),
  "tool.updated": medium("修改工具"),
  "tool.published": medium("上架工具"),
  "tool.unpublished": medium("下架工具"),
  "tool.deleted": medium("刪除工具"),
  "user.created": high("新增使用者"),
  "user.disabled": high("停用使用者"),
  "user.restored": high("復原使用者"),
  "user.reverted": high("還原使用者的變更紀錄"),
  "user.updated": high("修改使用者"),
} satisfies Record<string, ActionEntry>;

export type AuditAction = keyof typeof AUDIT_ACTIONS;

/** 資料庫可能有已停用的舊動作，讀取時一律先確認。 */
export const isAuditAction = (action: string): action is AuditAction => Object.hasOwn(AUDIT_ACTIONS, action);

/** 未登錄的動作視為中。 */
export const auditLevelOf = (action: string): AuditLevel => (isAuditAction(action) ? AUDIT_ACTIONS[action].level : "medium");

/** 列舉高或低等級的動作；中等級含未登錄的動作，查詢時以「不在高也不在低」表示。 */
export const actionsOfLevel = (level: "high" | "low"): string[] =>
  Object.keys(AUDIT_ACTIONS).filter((action) => auditLevelOf(action) === level);

/** 變更紀錄以外的欄位名稱。 */
const FIELD_LABELS: Record<string, string> = {
  ...POST_CHANGE_LABELS, ...REVISION_FIELD_LABELS,
  password: "密碼", status: "狀態", permissions: "權限", visibility: "公開狀態", navigation: "導覽", metadata: "資料",
  note: "內部備註", hint: "提示文字", sortOrder: "排序", altText: "替代文字", caption: "圖片說明",
  showContactForm: "顯示聯絡表單", contactSuccessMessage: "送出成功訊息",
  inquiryNotifyEnabled: "聯絡通知信", inquiryNotifyEmail: "通知收件信箱", trafficAdviceRules: "流量建議規則",
};
const MAX_FIELDS = 5;

function describeFields({ changedFields, placementKeys }: AuditSummary): string {
  if (!Array.isArray(changedFields) || changedFields.length === 0) return "";
  const positions = Array.isArray(placementKeys) ? [...new Set(placementKeys.map(placementLabel))].join("、") : "";
  const labelOf = (field: string) => {
    const label = Object.hasOwn(FIELD_LABELS, field) ? FIELD_LABELS[field] : "其他欄位";
    return field === "placements" && positions ? `${label}（${positions}）` : label;
  };
  const labels = [...new Set(changedFields.map(labelOf))];
  const shown = labels.slice(0, MAX_FIELDS).join("、");
  return `：${shown}${labels.length > MAX_FIELDS ? `等 ${labels.length} 項` : ""}`;
}

/** 不需要看懂程式代號的描述。摘要須先經 `sanitizeAuditSummary`。 */
export function describeAuditEvent({ action, summary }: { action: string; summary: AuditSummary }): string {
  if (!isAuditAction(action)) return `其他操作（${action}）`;
  const { text, counted }: ActionEntry = AUDIT_ACTIONS[action];
  const count = counted && typeof summary.affectedCount === "number" ? `，共 ${summary.affectedCount} 筆` : "";
  return `${typeof text === "string" ? text : text(summary)}${describeFields(summary)}${count}`;
}
