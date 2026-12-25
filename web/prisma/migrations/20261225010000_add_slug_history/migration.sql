-- 舊代稱紀錄。只新增物件、不改既有資料，可重複套用。
DO $$ BEGIN
  CREATE TYPE "SlugResource" AS ENUM ('POST', 'CATEGORY', 'TAG');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "SlugHistory" (
  "resourceType" "SlugResource" NOT NULL,
  "slug" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "SlugHistory_pkey" PRIMARY KEY ("resourceType", "slug")
);

CREATE INDEX IF NOT EXISTS "SlugHistory_resourceType_resourceId_idx" ON "SlugHistory"("resourceType", "resourceId");
