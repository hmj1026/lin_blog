-- 即時進度改由工作欄位聚合，避免控制逐筆工作時提早鎖定 batch。
DROP TRIGGER newsletter_batch_progress ON "NewsletterDeliveryJob";
CREATE OR REPLACE FUNCTION newsletter_batch_progress() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE outcome TEXT;
BEGIN
  IF OLD."batchId" IS NOT NULL THEN
    outcome := CASE WHEN OLD."status" IN ('QUEUED', 'RETRYABLE') THEN 'EXPIRED' WHEN OLD."status" = 'SENDING' THEN 'UNKNOWN' ELSE OLD."status"::TEXT END;
    UPDATE "NewsletterBackfillBatch" SET "archivedCounts" = jsonb_set("archivedCounts", ARRAY[outcome], to_jsonb(COALESCE(("archivedCounts"->>outcome)::INTEGER, 0) + 1)), "progressAt" = CURRENT_TIMESTAMP
    WHERE "id" = OLD."batchId";
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER newsletter_batch_progress AFTER DELETE ON "NewsletterDeliveryJob" FOR EACH ROW EXECUTE FUNCTION newsletter_batch_progress();
-- 工作已承接輪次範圍；預覽 header 保留規則及去重，移除讀者引用。
DELETE FROM "NewsletterBackfillPreviewMember" member USING "NewsletterBackfillBatch" batch WHERE member."previewId" = batch."previewId";
