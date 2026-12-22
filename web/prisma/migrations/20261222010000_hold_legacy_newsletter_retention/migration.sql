-- 寄信功能啟用前，舊申請沒有確認的機會；標記為尚未起算保存期，由 maintenance 在寄信就緒後一次起算 30 天。
ALTER TABLE "Subscriber" ADD COLUMN "retentionHeld" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Subscriber" SET "retentionHeld" = true WHERE "status" = 'PENDING' AND "requestId" IS NULL;
