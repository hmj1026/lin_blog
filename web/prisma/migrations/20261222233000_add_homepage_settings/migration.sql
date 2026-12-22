CREATE TYPE "CategoryPurpose" AS ENUM ('PROFESSIONAL', 'LIFE');
ALTER TABLE "Category" ADD COLUMN "purpose" "CategoryPurpose" NOT NULL DEFAULT 'PROFESSIONAL';
ALTER TABLE "SiteAppearance" ADD COLUMN "homeSections" JSONB, ADD COLUMN "navItems" JSONB;
