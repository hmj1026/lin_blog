-- 建立資料表
CREATE TABLE "Tool" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "calculatorKey" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "content" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Tool_pkey" PRIMARY KEY ("id")
);

-- 建立資料表
CREATE TABLE "ToolDraft" (
    "toolId" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "revision" SERIAL NOT NULL,
    "baseRevision" INTEGER NOT NULL,
    "restored" BOOLEAN NOT NULL DEFAULT false,
    "editorId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ToolDraft_pkey" PRIMARY KEY ("toolId")
);

-- 建立資料表
CREATE TABLE "ToolSlugHistory" (
    "slug" TEXT NOT NULL,
    "toolId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ToolSlugHistory_pkey" PRIMARY KEY ("slug")
);

-- 建立索引
CREATE UNIQUE INDEX "Tool_slug_key" ON "Tool"("slug");

-- 建立索引
CREATE UNIQUE INDEX "Tool_calculatorKey_key" ON "Tool"("calculatorKey");

-- 建立索引
CREATE INDEX "Tool_deletedAt_idx" ON "Tool"("deletedAt");

-- 建立索引
CREATE INDEX "ToolSlugHistory_toolId_idx" ON "ToolSlugHistory"("toolId");

-- 新增外鍵
ALTER TABLE "ToolDraft" ADD CONSTRAINT "ToolDraft_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "Tool"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 新增外鍵
ALTER TABLE "ToolSlugHistory" ADD CONSTRAINT "ToolSlugHistory_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "Tool"("id") ON DELETE CASCADE ON UPDATE CASCADE;

