-- Data migration: 冪等建立預設邀約類型；網址參數已存在時（含已刪除的類型）不變更

INSERT INTO "InquiryType" ("id", "slug", "name", "hint", "sortOrder", "updatedAt")
VALUES
  (gen_random_uuid()::text, 'project', '接案合作', '請說明專案內容、期望時程與預算範圍。', 10, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'lecture', '講課邀約', '請說明主題、對象、人數、時間與地點。', 20, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'experience', '日常體驗合作', '請說明體驗內容、品牌與合作方式。', 30, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;
