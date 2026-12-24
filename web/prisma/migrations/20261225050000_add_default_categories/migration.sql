-- 補上新版首頁使用的預設分類。名稱或 slug 任一相同就跳過（含已刪除的分類），不修改也不復活既有資料。
-- 名稱同時作為 slug。每個分類各自一段；上線前盤點出近似分類時，可直接刪掉該段。

INSERT INTO "Category" ("id", "slug", "name", "purpose")
SELECT 'cdefaultsocial', '社群與內容', '社群與內容', 'PROFESSIONAL'
WHERE NOT EXISTS (SELECT 1 FROM "Category" WHERE "name" = '社群與內容' OR "slug" = '社群與內容');

INSERT INTO "Category" ("id", "slug", "name", "purpose")
SELECT 'cdefaultbranddesign', '品牌與設計', '品牌與設計', 'PROFESSIONAL'
WHERE NOT EXISTS (SELECT 1 FROM "Category" WHERE "name" = '品牌與設計' OR "slug" = '品牌與設計');

INSERT INTO "Category" ("id", "slug", "name", "purpose")
SELECT 'cdefaultlife', '生活靈感', '生活靈感', 'LIFE'
WHERE NOT EXISTS (SELECT 1 FROM "Category" WHERE "name" = '生活靈感' OR "slug" = '生活靈感');
