-- 管理者測試工作不建立訂閱關係或複製收件信箱。
ALTER TABLE "NewsletterDeliveryJob" ALTER COLUMN "subscriberId" DROP NOT NULL;
ALTER TABLE "NewsletterDeliveryJob" ADD CONSTRAINT "NewsletterDeliveryJob_purpose_subject"
  CHECK (("purpose" = 'test' AND "subscriberId" IS NULL) OR ("purpose" IN ('confirmation', 'management') AND "subscriberId" IS NOT NULL));
