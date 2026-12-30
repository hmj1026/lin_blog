-- 保留裁切前的原圖，供後台重新裁切；既有圖片為 NULL，以圖片本身作為原圖
ALTER TABLE "Upload" ADD COLUMN "sourceStorageKey" TEXT,
ADD COLUMN "sourceMimeType" TEXT;
