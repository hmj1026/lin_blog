-- Prisma 6 的隱含多對多關聯表使用主鍵，Prisma 5 使用唯一索引。
-- 由 migration 建立的資料庫已是主鍵，正式站仍是唯一索引，因此只在缺少主鍵時新增。
DO $$
DECLARE
  join_table TEXT;
BEGIN
  FOREACH join_table IN ARRAY ARRAY['_PostCategories', '_PostTags'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = to_regclass(quote_ident(join_table)) AND contype = 'p'
    ) THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I PRIMARY KEY ("A", "B")', join_table, join_table || '_AB_pkey');
    END IF;
    EXECUTE format('DROP INDEX IF EXISTS %I', join_table || '_AB_unique');
  END LOOP;
END $$;
