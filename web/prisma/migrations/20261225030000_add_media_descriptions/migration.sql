-- 只新增可為空欄位；舊版程式會忽略，退版不需還原資料庫
ALTER TABLE "Upload" ADD COLUMN "altText" TEXT;
ALTER TABLE "Upload" ADD COLUMN "caption" TEXT;
ALTER TABLE "Post" ADD COLUMN "coverImageAlt" TEXT;
