-- AlterTable
ALTER TABLE "NewsletterDeliveryJob" ADD COLUMN     "siteName" TEXT;

-- 已產生過內容的工作當時寫死「Lin Blog」；補上名稱，重試時內容才會相同
UPDATE "NewsletterDeliveryJob" SET "siteName" = 'Lin Blog' WHERE "payloadFingerprint" IS NOT NULL;
