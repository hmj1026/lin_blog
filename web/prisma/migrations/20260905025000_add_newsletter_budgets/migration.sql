-- 本地預算不改變 provider 帳號方案，既有用量不重置。
ALTER TABLE "SiteSetting"
  ADD COLUMN "newsletterDailyLimit" INTEGER NOT NULL DEFAULT 80,
  ADD COLUMN "newsletterMonthlyLimit" INTEGER NOT NULL DEFAULT 2400,
  ADD COLUMN "newsletterBackfillDailyLimit" INTEGER NOT NULL DEFAULT 60;
ALTER TABLE "SiteSetting" ADD CONSTRAINT "SiteSetting_newsletter_budget_range"
  CHECK ("newsletterDailyLimit" > 0 AND "newsletterMonthlyLimit" > 0
    AND "newsletterBackfillDailyLimit" > 0 AND "newsletterBackfillDailyLimit" <= "newsletterDailyLimit");
