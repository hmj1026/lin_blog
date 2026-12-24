-- 首頁設定與關於我的草稿；不改動任何公開資料
CREATE TABLE "PageDraft" (
    "page" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "revision" SERIAL NOT NULL,
    "baseRevision" INTEGER NOT NULL,
    "restored" BOOLEAN NOT NULL DEFAULT false,
    "editorId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PageDraft_pkey" PRIMARY KEY ("page")
);
