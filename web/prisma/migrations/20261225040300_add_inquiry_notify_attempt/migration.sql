-- 重寄冷卻：最近一次嘗試寄送通知的時間

ALTER TABLE "ContactInquiry" ADD COLUMN "notifyAttemptedAt" TIMESTAMP(3);
