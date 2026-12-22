-- Add the lifecycle enum before the Subscriber columns that reference it.
CREATE TYPE "SubscriberStatus" AS ENUM ('PENDING', 'CONFIRMED', 'UNSUBSCRIBED');

-- Additive lifecycle and credential metadata. Opaque token values are never stored.
ALTER TABLE "Subscriber"
  ALTER COLUMN "name" DROP NOT NULL,
  ADD COLUMN "status" "SubscriberStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "confirmedAt" TIMESTAMP(3),
  ADD COLUMN "lastUnsubscribedAt" TIMESTAMP(3),
  ADD COLUMN "consentNoticeVersion" TEXT NOT NULL DEFAULT '2026-09-05-v1',
  ADD COLUMN "confirmationTokenHash" TEXT,
  ADD COLUMN "confirmationNonce" TEXT,
  ADD COLUMN "confirmationIssuedAt" TIMESTAMP(3),
  ADD COLUMN "confirmationExpiresAt" TIMESTAMP(3),
  ADD COLUMN "confirmationDeliveryRequestedAt" TIMESTAMP(3),
  ADD COLUMN "managementTokenHash" TEXT,
  ADD COLUMN "managementNonce" TEXT,
  ADD COLUMN "managementIssuedAt" TIMESTAMP(3),
  ADD COLUMN "managementExpiresAt" TIMESTAMP(3),
  ADD COLUMN "managementDeliveryRequestedAt" TIMESTAMP(3);

-- Legacy immediate-opt-in rows have no mailbox-ownership evidence. Convert every
-- row at one reviewable timestamp, retain the normalized Email/createdAt, and do
-- not populate confirmedAt or create any delivery work.
UPDATE "Subscriber"
SET
  "name" = NULL,
  "status" = 'PENDING',
  "requestedAt" = TIMESTAMP(3) '2026-09-05 00:00:00.000',
  "consentNoticeVersion" = '2026-09-05-v1';

CREATE UNIQUE INDEX "Subscriber_confirmationTokenHash_key"
  ON "Subscriber"("confirmationTokenHash");
CREATE UNIQUE INDEX "Subscriber_managementTokenHash_key"
  ON "Subscriber"("managementTokenHash");
CREATE INDEX "Subscriber_status_requestedAt_idx"
  ON "Subscriber"("status", "requestedAt");
CREATE INDEX "Subscriber_status_confirmedAt_idx"
  ON "Subscriber"("status", "confirmedAt");
CREATE INDEX "Subscriber_confirmationExpiresAt_idx"
  ON "Subscriber"("confirmationExpiresAt");
CREATE INDEX "Subscriber_managementExpiresAt_idx"
  ON "Subscriber"("managementExpiresAt");
