CREATE TABLE "NewsletterBackfillPreview" (
  "id" TEXT NOT NULL PRIMARY KEY, "version" TEXT NOT NULL, "cutoff" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL, "counts" JSONB NOT NULL, "filters" JSONB NOT NULL
);
CREATE INDEX "NewsletterBackfillPreview_expiresAt_idx" ON "NewsletterBackfillPreview"("expiresAt");
CREATE TABLE "NewsletterBackfillPreviewMember" (
  "previewId" TEXT NOT NULL, "subscriberId" TEXT NOT NULL, "requestId" TEXT NOT NULL,
  PRIMARY KEY ("previewId", "subscriberId"),
  CONSTRAINT "NewsletterBackfillPreviewMember_previewId_fkey" FOREIGN KEY ("previewId") REFERENCES "NewsletterBackfillPreview"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "NewsletterBackfillPreviewMember_subscriberId_fkey" FOREIGN KEY ("subscriberId") REFERENCES "Subscriber"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "NewsletterBackfillPreviewMember_subscriberId_idx" ON "NewsletterBackfillPreviewMember"("subscriberId");
