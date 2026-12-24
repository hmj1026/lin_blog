-- 版型改存文字代號，新增版型不需改資料庫；舊欄位保留供退版使用
ALTER TABLE "SiteAppearance" ADD COLUMN "layoutKey" TEXT NOT NULL DEFAULT 'CLASSIC';
UPDATE "SiteAppearance" SET "layoutKey" = "layout"::text;
