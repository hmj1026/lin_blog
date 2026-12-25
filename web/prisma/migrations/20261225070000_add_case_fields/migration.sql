-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "brandName" TEXT,
ADD COLUMN     "brandPublic" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "industryId" TEXT,
ADD COLUMN     "metrics" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "publishBlockedReason" TEXT;

-- AlterTable
ALTER TABLE "SiteSetting" ADD COLUMN     "showCases" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "Industry" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Industry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Industry_slug_key" ON "Industry"("slug");

-- CreateIndex
CREATE INDEX "Industry_deletedAt_sortOrder_idx" ON "Industry"("deletedAt", "sortOrder");

-- CreateIndex
CREATE INDEX "Post_industryId_idx" ON "Post"("industryId");

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_industryId_fkey" FOREIGN KEY ("industryId") REFERENCES "Industry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
