-- CreateEnum
CREATE TYPE "SiteLayout" AS ENUM ('CLASSIC', 'EDITORIAL');

-- CreateTable
CREATE TABLE "SiteAppearance" (
    "key" TEXT NOT NULL,
    "layout" "SiteLayout" NOT NULL DEFAULT 'CLASSIC',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteAppearance_pkey" PRIMARY KEY ("key")
);
