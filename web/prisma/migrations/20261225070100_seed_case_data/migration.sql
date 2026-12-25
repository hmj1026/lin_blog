-- Data migration: 冪等建立預設產業、服務標籤與三篇範例案例草稿
-- 同名、同代稱、舊代稱或已刪除的資料一律跳過，不覆寫也不復原
-- 識別碼沿用 cuid 外形（c 開頭、不含連字號），後台的輸入驗證只接受這種格式
-- 整合測試以分號切開語句執行，字串內不可使用分號

INSERT INTO "Industry" ("id", "slug", "name", "sortOrder", "updatedAt")
SELECT 'c' || replace(gen_random_uuid()::text, '-', ''), v.slug, v.name, v.sort_order, CURRENT_TIMESTAMP
FROM (VALUES
  ('medical', '醫療服務', 10),
  ('travel', '旅遊服務', 20),
  ('professional', '專業服務', 30)
) AS v(slug, name, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM "Industry" i WHERE i."slug" = v.slug OR i."name" = v.name);

INSERT INTO "Tag" ("id", "slug", "name")
SELECT 'c' || replace(gen_random_uuid()::text, '-', ''), v.slug, v.name
FROM (VALUES
  ('social-strategy', '社群策略'),
  ('seo-aio', 'SEO／AIO'),
  ('line-content', 'LINE 內容')
) AS v(slug, name)
-- 名稱比對去除前後空白（含全形空白）且不分大小寫
WHERE NOT EXISTS (
    SELECT 1 FROM "Tag" t
    WHERE t."slug" = v.slug OR lower(btrim(t."name", E' \t\r\n\u3000')) = lower(v.name)
  )
  AND NOT EXISTS (SELECT 1 FROM "SlugHistory" h WHERE h."resourceType" = 'TAG' AND h."slug" IN (v.slug, v.name));

WITH samples(slug, title, industry_slug, industry_name, tag_slug, tag_name) AS (VALUES
  ('sample-case-medical', '【範例】醫療服務案例標題', 'medical', '醫療服務', 'seo-aio', 'SEO／AIO'),
  ('sample-case-travel', '【範例】旅遊服務案例標題', 'travel', '旅遊服務', 'social-strategy', '社群策略'),
  ('sample-case-professional', '【範例】專業服務案例標題', 'professional', '專業服務', 'line-content', 'LINE 內容')
), inserted AS (
  INSERT INTO "Post" ("id", "slug", "title", "excerpt", "content", "type", "status", "industryId", "metrics", "updatedAt")
  SELECT
    'c' || replace(gen_random_uuid()::text, '-', ''),
    s.slug,
    s.title,
    '請用一兩句話說明這個案例的情境與成果。',
    '<h2>背景與挑戰</h2><p>請說明服務對象的情境與想解決的問題，避免寫出可辨識客戶身分的資訊。</p><h2>做法</h2><p>請說明策略與執行步驟。</p><h2>成果</h2><p>請說明實際結果。成果指標在確認來源與公開授權前維持不公開。</p>',
    'CASE',
    'DRAFT',
    (SELECT i."id" FROM "Industry" i
      WHERE i."deletedAt" IS NULL AND (i."slug" = s.industry_slug OR i."name" = s.industry_name)
      ORDER BY (i."slug" = s.industry_slug) DESC LIMIT 1),
    '[
      {"name":"指標一","value":"待確認","period":"待確認","basis":"待確認","sourceNote":"","public":false},
      {"name":"指標二","value":"待確認","period":"待確認","basis":"待確認","sourceNote":"","public":false},
      {"name":"指標三","value":"待確認","period":"待確認","basis":"待確認","sourceNote":"","public":false}
    ]'::jsonb,
    CURRENT_TIMESTAMP
  FROM samples s
  WHERE NOT EXISTS (SELECT 1 FROM "Post" p WHERE p."slug" = s.slug)
    AND NOT EXISTS (SELECT 1 FROM "SlugHistory" h WHERE h."resourceType" = 'POST' AND h."slug" = s.slug)
  RETURNING "id", "slug"
)
INSERT INTO "_PostTags" ("A", "B")
SELECT inserted."id", t."id"
FROM inserted
JOIN samples s ON s.slug = inserted."slug"
-- 既有的同名標籤代稱可能不同（上方因此沒有建立），改連到它
JOIN LATERAL (
  SELECT x."id" FROM "Tag" x
  WHERE x."deletedAt" IS NULL
    AND (x."slug" = s.tag_slug OR lower(btrim(x."name", E' \t\r\n\u3000')) = lower(s.tag_name))
  ORDER BY (x."slug" = s.tag_slug) DESC
  LIMIT 1
) t ON TRUE;
