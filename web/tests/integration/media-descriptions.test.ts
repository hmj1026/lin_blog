import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const MIGRATION = "prisma/migrations/20261225030000_add_media_descriptions/migration.sql";

describe("媒體替代文字與封面替代文字（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("migration 只新增可為空欄位，既有媒體與文章內容不變", async () => {
    const statements = readFileSync(MIGRATION, "utf8")
      .replace(/^--.*$/gm, "").split(";").map((sql) => sql.trim()).filter(Boolean);
    await prisma.$transaction(async (tx) => {
      // 暫存表遮蔽同名資料表，模擬升級前的結構
      await tx.$executeRawUnsafe('CREATE TEMP TABLE "Upload" ("id" TEXT, "originalName" TEXT) ON COMMIT DROP');
      await tx.$executeRawUnsafe('CREATE TEMP TABLE "Post" ("id" TEXT, "title" TEXT, "coverImage" TEXT) ON COMMIT DROP');
      await tx.$executeRawUnsafe(`INSERT INTO "Upload" VALUES ('u1', '舊圖.png')`);
      await tx.$executeRawUnsafe(`INSERT INTO "Post" VALUES ('p1', '舊文章', '/api/files/u1')`);
      for (const sql of statements) await tx.$executeRawUnsafe(sql);

      expect(await tx.$queryRawUnsafe('SELECT * FROM "Upload"'))
        .toEqual([{ id: "u1", originalName: "舊圖.png", altText: null, caption: null }]);
      expect(await tx.$queryRawUnsafe('SELECT * FROM "Post"'))
        .toEqual([{ id: "p1", title: "舊文章", coverImage: "/api/files/u1", coverImageAlt: null }]);
    });
  });

  it("新欄位可寫入並讀回", async () => {
    const upload = await prisma.upload.create({
      data: { originalName: "a.png", storageKey: "a.png", mimeType: "image/png", size: 1, altText: "山景", caption: "清晨" },
    });
    const post = await prisma.post.create({ data: { slug: "p", title: "文章", excerpt: "摘要", content: "內文", coverImageAlt: "封面說明" } });

    expect(await prisma.upload.findUnique({ where: { id: upload.id } })).toMatchObject({ altText: "山景", caption: "清晨" });
    expect(await prisma.post.findUnique({ where: { id: post.id } })).toMatchObject({ coverImageAlt: "封面說明" });
  });
});
