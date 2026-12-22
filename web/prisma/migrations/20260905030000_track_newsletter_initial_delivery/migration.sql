-- 跟隨申請輪次保存最小處理證據，工作 30 天清理後不重新授予初次補寄資格。
ALTER TABLE "Subscriber" ADD COLUMN "requestInitialDeliveryId" TEXT;
UPDATE "Subscriber" subscriber SET "requestInitialDeliveryId" = initial."id"
FROM "NewsletterDeliveryJob" initial
WHERE initial."subscriberId" = subscriber."id" AND initial."requestId" = subscriber."requestId"
  AND initial."initialKey" IS NOT NULL AND initial."purpose" = 'confirmation';
