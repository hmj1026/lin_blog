-- 只新增可為空欄位；舊版程式會忽略，退版不需還原資料庫
ALTER TABLE "Subscriber" ADD COLUMN "subscribePlacement" TEXT;
ALTER TABLE "SiteSetting" ADD COLUMN "newsletterConfirmHint" TEXT;
