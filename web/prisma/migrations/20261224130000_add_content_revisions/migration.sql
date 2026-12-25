CREATE TYPE "ContentRevisionKind" AS ENUM ('UPDATE', 'RESTORE', 'MERGE');
CREATE TABLE "ContentRevision" (
    "id" SERIAL NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "kind" "ContentRevisionKind" NOT NULL,
    "snapshot" JSONB NOT NULL,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentRevision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ContentRevision_resourceType_resourceId_id_idx" ON "ContentRevision"("resourceType", "resourceId", "id");
ALTER TABLE "PostVersion" ADD COLUMN "snapshot" JSONB;
