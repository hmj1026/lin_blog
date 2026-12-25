-- 只掛在已刪除分類的文章，補上接續的分類，讓分類篩選找得到（業主 2026-12-25 同意）：
--   已刪除的「策略」→「行銷策略」、已刪除的「社群」→「社群與內容」
-- 只新增分類關聯：不修改或刪除文章，也保留與已刪除分類的關聯，復原分類時不受影響。
-- 已有使用中分類或在垃圾桶的文章不處理；目標分類不存在或已刪除時跳過。

INSERT INTO "_PostCategories" ("A", "B")
SELECT DISTINCT target."id", link."B"
FROM (VALUES ('策略', '行銷策略'), ('社群', '社群與內容')) AS mapping(source_slug, target_slug)
JOIN "Category" source ON source."slug" = mapping.source_slug AND source."deletedAt" IS NOT NULL
JOIN "Category" target ON target."slug" = mapping.target_slug AND target."deletedAt" IS NULL
JOIN "_PostCategories" link ON link."A" = source."id"
JOIN "Post" post ON post."id" = link."B" AND post."deletedAt" IS NULL
WHERE NOT EXISTS (
  SELECT 1 FROM "_PostCategories" active
  JOIN "Category" category ON category."id" = active."A" AND category."deletedAt" IS NULL
  WHERE active."B" = post."id"
)
ON CONFLICT DO NOTHING;
