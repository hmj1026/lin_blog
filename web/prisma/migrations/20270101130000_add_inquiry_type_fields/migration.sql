-- CreateEnum
CREATE TYPE "InquiryFieldGroup" AS ENUM ('NONE', 'PROJECT', 'LECTURE', 'EXPERIENCE');

-- AlterTable
ALTER TABLE "InquiryType" ADD COLUMN     "fieldGroup" "InquiryFieldGroup" NOT NULL DEFAULT 'NONE';

-- AlterTable
ALTER TABLE "ContactInquiry" ADD COLUMN     "details" JSONB;

