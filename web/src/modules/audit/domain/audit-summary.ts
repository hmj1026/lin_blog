import { POST_CHANGE_LABELS } from "@/modules/posts/client";
import { REVISION_FIELDS } from "@/modules/revisions/fields";
import { sitePageSchema } from "@/modules/site-pages/schema";
import { siteSettingSchema, aboutContentSchema } from "@/lib/validations/site-setting.schema";

export type AuditSummaryValue = string | number | boolean | null | string[];
export type AuditSummary = Record<string, AuditSummaryValue>;

const ALLOWED_KEYS = new Set([
  "affectedCount",
  "changedFields",
  "fromRoleId",
  "toRoleId",
  "fromLayout",
  "toLayout",
  // 版面圖片的位置代號，不含圖片或文字
  "placementKeys",
  "fromStatus",
  "toStatus",
  "scope",
  "referenceCount",
  "referenceIds",
  "filterStatus",
  "filterTypeId",
  // 活動紀錄匯出自己的篩選條件
  "filterFrom",
  "filterTo",
  "filterActor",
  "filterResource",
  "filterType",
  "filterLevel",
]);

/** 批次操作一次最多 100 篇，須能列出全部識別碼；其他清單以 20 項為限。 */
const MAX_ITEMS = 20;
const MAX_REFERENCES = 100;

// 站點設定與 About 的欄位名皆為非敏感識別字（值不會進 changedFields），
// 以 schema shape 作為單一事實來源，讓稽核可記錄實際變更的設定欄位。
const SITE_SETTING_FIELD_KEYS = [
  ...Object.keys(siteSettingSchema.shape),
  ...Object.keys(aboutContentSchema.shape),
];

const ALLOWED_CHANGED_FIELDS = new Set([
  "email",
  "name",
  // 角色識別鍵；僅記錄欄位名而非內容。
  "key",
  "roleId",
  // 僅記錄「密碼曾被重設」的事實，不儲存任何密碼內容。
  "password",
  "status",
  "permissions",
  "visibility",
  "navigation",
  "metadata",
  // 合作聯絡與邀約類型的欄位名；只記錄有異動，不含內容。
  "note",
  "slug",
  "hint",
  "enabled",
  "sortOrder",
  "showContactForm",
  "contactSuccessMessage",
  "inquiryNotifyEnabled",
  "inquiryNotifyEmail",
  "trafficAdviceRules",
  "altText",
  "caption",
  ...SITE_SETTING_FIELD_KEYS,
  // 改由首頁草稿發布前，記在站點設定的舊紀錄仍要看得到
  "showBlogLink",
  "showAbout",
  "showCases",
]);

// 還原涵蓋多種項目；欄位名稱皆來自變更紀錄的白名單，不含憑證。
const REVISION_FIELD_KEYS = new Set<string>(Object.values(REVISION_FIELDS).flat());
/** 以變更紀錄還原的動作；使用者與角色屬高風險，另用自己的動作。 */
const REVISION_ACTIONS = new Set(["revision.restored", "user.reverted", "role.reverted"]);
const HOMEPAGE_FIELDS = new Set<string>(REVISION_FIELDS.homepage);
const POST_CHANGE_FIELDS = new Set(Object.keys(POST_CHANGE_LABELS));
const PAGE_FIELDS = new Set(Object.keys(sitePageSchema.shape));
const SERVICES_FIELDS = new Set<string>(REVISION_FIELDS.services);

/** 將 audit 摘要縮減為有界且不含密碼、token 或完整內容的白名單資料。 */
export function sanitizeAuditSummary(value: unknown, action?: string): AuditSummary {
  const reverting = action !== undefined && REVISION_ACTIONS.has(action);
  const allowedFields = action === "appearance.homepage_updated" ? HOMEPAGE_FIELDS
    : reverting ? REVISION_FIELD_KEYS
    : action === "post.changes_published" ? POST_CHANGE_FIELDS
    : action === "page.collaboration_updated" ? PAGE_FIELDS
    : action === "page.services_updated" ? SERVICES_FIELDS : ALLOWED_CHANGED_FIELDS;
  // 還原與發布變更的欄位名稱都來自固定清單，全部保留
  const maxFields = reverting || action === "post.changes_published" ? allowedFields.size : MAX_ITEMS;
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  const result: AuditSummary = {};
  for (const [key, rawValue] of Object.entries(value)) {
    if (!ALLOWED_KEYS.has(key)) continue;
    if (key === "changedFields") {
      if (Array.isArray(rawValue)) {
        result[key] = rawValue
          .filter((item): item is string => typeof item === "string" && allowedFields.has(item))
          .slice(0, maxFields);
      }
      continue;
    }
    if (typeof rawValue === "string") result[key] = rawValue.slice(0, 200);
    else if (typeof rawValue === "number" && Number.isFinite(rawValue)) result[key] = rawValue;
    else if (typeof rawValue === "boolean" || rawValue === null) result[key] = rawValue;
    else if (Array.isArray(rawValue)) {
      result[key] = rawValue
        .filter((item): item is string => typeof item === "string")
        .slice(0, key === "referenceIds" ? MAX_REFERENCES : MAX_ITEMS)
        .map((item) => item.slice(0, 100));
    }
  }
  return result;
}
