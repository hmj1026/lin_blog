-- 頁首搜尋入口、頁尾社群連結與頁尾電子報的顯示開關；預設開啟，與升級前相同
ALTER TABLE "SiteSetting" ADD COLUMN "showSearchEntry" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "showFooterSocial" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "showFooterNewsletter" BOOLEAN NOT NULL DEFAULT true;
