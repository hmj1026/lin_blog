ALTER TYPE "NewsletterDeliveryStatus" ADD VALUE 'RETRYABLE';
ALTER TABLE "NewsletterDeliveryJob" ALTER COLUMN "nextAttemptAt" DROP NOT NULL;
ALTER TABLE "NewsletterDeliveryJob" ADD COLUMN "uncertain" BOOLEAN NOT NULL DEFAULT false;
-- 升級前的結果不明仍需保守持有名額；已終止工作不自動重新排程。
UPDATE "NewsletterDeliveryJob" SET "uncertain" = true WHERE "status" IN ('UNKNOWN', 'SENDING');
UPDATE "NewsletterDeliveryJob" SET "nextAttemptAt" = NULL WHERE "status" NOT IN ('QUEUED', 'SENDING');
