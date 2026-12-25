-- 仍沒有使用中分類的既有文章，預設歸到「行銷策略」，讓分類篩選找得到（業主 2026-12-25 同意）。
-- 在 20261225090000 之後執行，已補上接續分類的文章不受影響。
-- 只新增分類關聯：不修改或刪除文章，也保留既有關聯。之後可在後台改成其他分類。
-- 實戰案例與垃圾桶的文章不處理；沒有使用中的「行銷策略」時跳過。

INSERT INTO "_PostCategories" ("A", "B")
SELECT target."id", post."id"
FROM "Post" post
JOIN "Category" target ON target."slug" = '行銷策略' AND target."deletedAt" IS NULL
WHERE post."deletedAt" IS NULL
  AND post."type" = 'ARTICLE'
  AND NOT EXISTS (
    SELECT 1 FROM "_PostCategories" active
    JOIN "Category" category ON category."id" = active."A" AND category."deletedAt" IS NULL
    WHERE active."B" = post."id"
  )
ON CONFLICT DO NOTHING;
