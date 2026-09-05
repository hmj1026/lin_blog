-- 新欄位保持 NULL：既有資料不取得延後確認資格，也不延長期限。
ALTER TABLE "Subscriber"
  ADD COLUMN "requestId" TEXT,
  ADD COLUMN "requestSource" TEXT,
  ADD COLUMN "requestNoticeVersion" TEXT,
  ADD COLUMN "requestRetentionDays" INTEGER,
  ADD COLUMN "requestExpiresAt" TIMESTAMP(3),
  ADD COLUMN "requestFirstAcceptedAt" TIMESTAMP(3),
  ADD CONSTRAINT "Subscriber_request_snapshot_check" CHECK (
    (num_nonnulls("requestId", "requestSource", "requestNoticeVersion", "requestRetentionDays", "requestExpiresAt", "requestFirstAcceptedAt") = 0)
    OR (
      num_nonnulls("requestId", "requestSource", "requestNoticeVersion", "requestRetentionDays", "requestExpiresAt") = 5
      AND "requestSource" IN ('DEFERRED', 'ONLINE')
      AND "requestRetentionDays" BETWEEN 30 AND 365
    )
  );
CREATE INDEX "Subscriber_status_requestExpiresAt_idx" ON "Subscriber"("status", "requestExpiresAt");
