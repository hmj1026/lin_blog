-- 公開中的文章與案例尚未發布的變更；只新增資料表，不改動既有資料
-- CreateTable
CREATE TABLE "PostDraft" (
    "postId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "coverImage" TEXT,
    "coverImageAlt" TEXT,
    "readingTime" TEXT,
    "allowRawHtml" BOOLEAN NOT NULL,
    "showRawHtmlToc" BOOLEAN NOT NULL,
    "type" "PostType" NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "ogImage" TEXT,
    "categoryIds" TEXT[],
    "tagIds" TEXT[],
    "industryId" TEXT,
    "metrics" JSONB NOT NULL,
    "brandName" TEXT,
    "brandPublic" BOOLEAN NOT NULL,
    "revision" SERIAL NOT NULL,
    "basePublicUpdatedAt" TIMESTAMP(3) NOT NULL,
    "editorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PostDraft_pkey" PRIMARY KEY ("postId")
);

-- AddForeignKey
ALTER TABLE "PostDraft" ADD CONSTRAINT "PostDraft_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

