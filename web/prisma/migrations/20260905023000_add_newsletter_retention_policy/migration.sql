-- 僅設定預設政策；既有 Subscriber 輪次快照不追溯更新。
ALTER TABLE "SiteSetting" ADD COLUMN "newsletterRetentionDays" INTEGER NOT NULL DEFAULT 180;
ALTER TABLE "SiteSetting" ADD CONSTRAINT "SiteSetting_newsletter_retention_range"
  CHECK ("newsletterRetentionDays" BETWEEN 30 AND 365);
