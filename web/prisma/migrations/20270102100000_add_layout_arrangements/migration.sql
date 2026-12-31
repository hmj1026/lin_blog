-- AlterTable
ALTER TABLE "SiteAppearance" ADD COLUMN     "arrangements" JSONB,
ADD COLUMN     "layoutSelection" JSONB,
ADD COLUMN     "placements" JSONB,
ADD COLUMN     "sectionExtras" JSONB;
