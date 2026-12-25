-- 分類用途新增「隱藏」。PostgreSQL 不可在新增列舉值的同一交易中使用它，因此單獨一個 migration。
ALTER TYPE "CategoryPurpose" ADD VALUE IF NOT EXISTS 'HIDDEN';
