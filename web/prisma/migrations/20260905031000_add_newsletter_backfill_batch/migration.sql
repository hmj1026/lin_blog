CREATE TABLE "NewsletterBackfillBatch" (
  "id" TEXT PRIMARY KEY, "previewId" TEXT NOT NULL UNIQUE REFERENCES "NewsletterBackfillPreview"("id") ON DELETE RESTRICT,
  "actorId" TEXT NOT NULL, "lastActorId" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "configurationFingerprint" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL, "progressAt" TIMESTAMP(3) NOT NULL,
  "pauseCode" TEXT, "included" INTEGER NOT NULL DEFAULT 0, "skipped" INTEGER NOT NULL DEFAULT 0, "archivedCounts" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "NewsletterBackfillBatch_status_check" CHECK ("status" IN ('ACTIVE', 'PAUSED', 'CANCELLED')),
  CONSTRAINT "NewsletterBackfillBatch_counts_check" CHECK ("included" >= 0 AND "skipped" >= 0)
);
CREATE INDEX "NewsletterBackfillBatch_createdAt_idx" ON "NewsletterBackfillBatch"("createdAt");
ALTER TABLE "NewsletterDeliveryJob" ADD COLUMN "batchId" TEXT REFERENCES "NewsletterBackfillBatch"("id") ON DELETE RESTRICT;
ALTER TABLE "NewsletterDeliveryJob" ADD CONSTRAINT "NewsletterDeliveryJob_batch_check" CHECK ("batchId" IS NULL OR ("purpose" = 'confirmation' AND "initialKey" IS NOT NULL));
CREATE INDEX "NewsletterDeliveryJob_batchId_status_idx" ON "NewsletterDeliveryJob"("batchId", "status");

-- 純 aggregate 投影：所有 FK cascade 與中繼資料清理都在刪除交易內保存統計，沒有收件人或輪次引用。
CREATE FUNCTION newsletter_batch_progress() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE outcome TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."batchId" IS NOT NULL THEN
      outcome := CASE WHEN OLD."status" IN ('QUEUED', 'RETRYABLE') THEN 'EXPIRED' WHEN OLD."status" = 'SENDING' THEN 'UNKNOWN' ELSE OLD."status"::TEXT END;
      UPDATE "NewsletterBackfillBatch" SET "archivedCounts" = jsonb_set("archivedCounts", ARRAY[outcome], to_jsonb(COALESCE(("archivedCounts"->>outcome)::INTEGER, 0) + 1)), "progressAt" = CURRENT_TIMESTAMP
      WHERE "id" = OLD."batchId";
    END IF;
    RETURN OLD;
  END IF;
  IF NEW."batchId" IS NOT NULL THEN
    UPDATE "NewsletterBackfillBatch" SET "progressAt" = GREATEST("progressAt", COALESCE(NEW."completedAt", NEW."lastAttemptAt", NEW."requestedAt")) WHERE "id" = NEW."batchId";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER newsletter_batch_progress AFTER INSERT OR UPDATE OR DELETE ON "NewsletterDeliveryJob" FOR EACH ROW EXECUTE FUNCTION newsletter_batch_progress();
