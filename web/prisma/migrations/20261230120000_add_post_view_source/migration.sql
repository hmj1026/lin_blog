-- 瀏覽來源；既有事件只記到文章自己的網址，無法還原，保留 NULL（未記錄）
ALTER TABLE "PostViewEvent" ADD COLUMN "source" TEXT;
