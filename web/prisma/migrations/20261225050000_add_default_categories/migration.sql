-- 補上新版首頁使用的預設分類，不修改也不復活既有資料。下列任一成立就跳過：
--   1. 名稱相同（忽略前後空白，含全形空白）或 slug 相同，含已刪除的分類
--   2. 代稱是某分類的舊代稱：新增後舊網址會改指向空分類，原本的 301 失效
-- 名稱同時作為 slug。每個分類各自一段；上線前盤點出近似分類時，可直接刪掉該段。

INSERT INTO "Category" ("id", "slug", "name", "purpose")
SELECT 'cdefaultsocial', '社群與內容', '社群與內容', 'PROFESSIONAL'
WHERE NOT EXISTS (SELECT 1 FROM "Category" WHERE btrim("name", E' \t\r\n\u3000') = '社群與內容' OR "slug" = '社群與內容')
  AND NOT EXISTS (SELECT 1 FROM "SlugHistory" WHERE "resourceType" = 'CATEGORY' AND "slug" = '社群與內容');

INSERT INTO "Category" ("id", "slug", "name", "purpose")
SELECT 'cdefaultbranddesign', '品牌與設計', '品牌與設計', 'PROFESSIONAL'
WHERE NOT EXISTS (SELECT 1 FROM "Category" WHERE btrim("name", E' \t\r\n\u3000') = '品牌與設計' OR "slug" = '品牌與設計')
  AND NOT EXISTS (SELECT 1 FROM "SlugHistory" WHERE "resourceType" = 'CATEGORY' AND "slug" = '品牌與設計');

INSERT INTO "Category" ("id", "slug", "name", "purpose")
SELECT 'cdefaultlife', '生活靈感', '生活靈感', 'LIFE'
WHERE NOT EXISTS (SELECT 1 FROM "Category" WHERE btrim("name", E' \t\r\n\u3000') = '生活靈感' OR "slug" = '生活靈感')
  AND NOT EXISTS (SELECT 1 FROM "SlugHistory" WHERE "resourceType" = 'CATEGORY' AND "slug" = '生活靈感');
