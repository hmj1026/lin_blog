-- CreateEnum
CREATE TYPE "InquiryStatus" AS ENUM ('UNREAD', 'READ', 'REPLIED', 'CLOSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "InquiryNotifyStatus" AS ENUM ('DISABLED', 'SENT', 'FAILED');

-- AlterTable
ALTER TABLE "SiteSetting" ADD COLUMN     "contactSuccessMessage" TEXT,
ADD COLUMN     "inquiryNotifyEmail" TEXT,
ADD COLUMN     "inquiryNotifyEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "showContactForm" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "InquiryType" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hint" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InquiryType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactInquiry" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "typeName" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "note" TEXT,
    "status" "InquiryStatus" NOT NULL DEFAULT 'UNREAD',
    "consentVersion" TEXT NOT NULL,
    "notifyStatus" "InquiryNotifyStatus",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ContactInquiry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InquiryRetentionState" (
    "id" TEXT NOT NULL,
    "lastPurgedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InquiryRetentionState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InquiryType_slug_key" ON "InquiryType"("slug");

-- CreateIndex
CREATE INDEX "InquiryType_deletedAt_sortOrder_idx" ON "InquiryType"("deletedAt", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "ContactInquiry_submissionId_key" ON "ContactInquiry"("submissionId");

-- CreateIndex
CREATE INDEX "ContactInquiry_expiresAt_idx" ON "ContactInquiry"("expiresAt");

-- CreateIndex
CREATE INDEX "ContactInquiry_deletedAt_status_createdAt_idx" ON "ContactInquiry"("deletedAt", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ContactInquiry_deletedAt_createdAt_idx" ON "ContactInquiry"("deletedAt", "createdAt");

-- CreateIndex
CREATE INDEX "ContactInquiry_typeId_idx" ON "ContactInquiry"("typeId");

-- AddForeignKey
ALTER TABLE "ContactInquiry" ADD CONSTRAINT "ContactInquiry_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "InquiryType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
