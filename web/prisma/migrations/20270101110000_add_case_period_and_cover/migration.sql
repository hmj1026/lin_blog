-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "caseCoverImage" TEXT,
ADD COLUMN     "caseCoverImageAlt" TEXT,
ADD COLUMN     "casePeriod" TEXT;

-- AlterTable
ALTER TABLE "PostDraft" ADD COLUMN     "caseCoverImage" TEXT,
ADD COLUMN     "caseCoverImageAlt" TEXT,
ADD COLUMN     "casePeriod" TEXT;

