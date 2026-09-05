-- CreateEnum
CREATE TYPE "NewsletterDeliveryStatus" AS ENUM ('QUEUED', 'SENDING', 'ACCEPTED', 'FAILED', 'UNKNOWN', 'CANCELLED', 'EXPIRED');

-- CreateTable
CREATE TABLE "NewsletterDeliveryJob" (
    "id" TEXT NOT NULL,
    "subscriberId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "requestId" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "initialKey" TEXT,
    "status" "NewsletterDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "firstAttemptAt" TIMESTAMP(3),
    "lastAttemptAt" TIMESTAMP(3),
    "leaseOwner" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "idempotencyKey" TEXT NOT NULL,
    "configurationFingerprint" TEXT,
    "payloadFingerprint" TEXT,
    "credentialNonce" TEXT,
    "credentialIssuedAt" TIMESTAMP(3),
    "credentialExpiresAt" TIMESTAMP(3),
    "credentialTokenHash" TEXT,
    "quotaReservedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "NewsletterDeliveryJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NewsletterQuotaPeriod" (
    "id" TEXT NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NewsletterQuotaPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NewsletterWorkerState" (
    "id" TEXT NOT NULL,
    "leaseOwner" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "nextCallAt" TIMESTAMP(3),
    "pausedUntil" TIMESTAMP(3),
    "pauseCode" TEXT,
    "pausedFingerprint" TEXT,
    "lastStartedAt" TIMESTAMP(3),
    "lastFinishedAt" TIMESTAMP(3),
    "lastAttempts" INTEGER NOT NULL DEFAULT 0,
    "lastAccepted" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" TEXT,

    CONSTRAINT "NewsletterWorkerState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NewsletterDeliveryJob_initialKey_key" ON "NewsletterDeliveryJob"("initialKey");

-- CreateIndex
CREATE UNIQUE INDEX "NewsletterDeliveryJob_idempotencyKey_key" ON "NewsletterDeliveryJob"("idempotencyKey");

-- CreateIndex
CREATE INDEX "NewsletterDeliveryJob_status_nextAttemptAt_requestedAt_idx" ON "NewsletterDeliveryJob"("status", "nextAttemptAt", "requestedAt");

-- CreateIndex
CREATE INDEX "NewsletterDeliveryJob_subscriberId_purpose_requestedAt_idx" ON "NewsletterDeliveryJob"("subscriberId", "purpose", "requestedAt");

-- CreateIndex
CREATE INDEX "NewsletterDeliveryJob_completedAt_idx" ON "NewsletterDeliveryJob"("completedAt");

-- AddForeignKey
ALTER TABLE "NewsletterDeliveryJob" ADD CONSTRAINT "NewsletterDeliveryJob_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "Subscriber"("id") ON DELETE CASCADE ON UPDATE CASCADE;

