CREATE TABLE "SitePage" (
    "key" TEXT NOT NULL,
    "title" TEXT,
    "content" TEXT,
    "allowRawHtml" BOOLEAN NOT NULL DEFAULT false,
    "showRawHtmlToc" BOOLEAN NOT NULL DEFAULT false,
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SitePage_pkey" PRIMARY KEY ("key")
);
