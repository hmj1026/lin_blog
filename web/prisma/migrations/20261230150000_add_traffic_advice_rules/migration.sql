-- 「建議檢查的文章」的判斷門檻；null 表示使用預設門檻
ALTER TABLE "SiteSetting" ADD COLUMN "trafficAdviceRules" JSONB;
