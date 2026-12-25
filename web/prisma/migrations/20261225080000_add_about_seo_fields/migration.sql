-- AlterTable
ALTER TABLE "SiteSetting" ADD COLUMN     "aboutSeoTitle" TEXT,
ADD COLUMN     "aboutSeoDescription" TEXT,
ADD COLUMN     "aboutHideTitle" BOOLEAN NOT NULL DEFAULT false;
