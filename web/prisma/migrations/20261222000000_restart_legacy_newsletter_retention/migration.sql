-- 保留既有訂閱申請：原 lifecycle migration 的固定時間已逾 30 天，首輪 maintenance 會立即清除。
-- 只對未曾以新版流程重提的 legacy PENDING，從套用當下（UTC）重新起算 30 天；不確認、不給補寄資格。
UPDATE "Subscriber"
SET "requestedAt" = timezone('UTC', now())
WHERE "status" = 'PENDING'
  AND "requestId" IS NULL
  AND "requestExpiresAt" IS NULL
  AND "requestedAt" = TIMESTAMP(3) '2026-09-05 00:00:00.000';
