/**
 * 預設邀約類型。修改時同步更新 web/scripts/init-admin.js；
 * 既有部署由 migration 20261225040100_seed_inquiry_types 建立。
 */
export const DEFAULT_INQUIRY_TYPES = [
  { slug: "project", name: "接案合作", hint: "請說明專案內容、期望時程與預算範圍。", sortOrder: 10 },
  { slug: "lecture", name: "講課邀約", hint: "請說明主題、對象、人數、時間與地點。", sortOrder: 20 },
  { slug: "experience", name: "日常體驗合作", hint: "請說明體驗內容、品牌與合作方式。", sortOrder: 30 },
];
