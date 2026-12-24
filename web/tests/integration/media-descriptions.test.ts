import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { mediaUseCases } from "@/modules/media";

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

  const addUpload = (originalName: string, data: { altText?: string; mimeType?: string; deletedAt?: Date } = {}) =>
    prisma.upload.create({ data: { originalName, storageKey: originalName, mimeType: "image/png", size: 1, ...data } });
  const names = async (params: Parameters<typeof mediaUseCases.listUploadsPage>[0]) =>
    (await mediaUseCases.listUploadsPage(params)).items.map((item) => item.originalName).sort();

  it("可用檔名或替代文字搜尋，不含已刪除的媒體", async () => {
    await addUpload("a.png", { altText: "阿里山日出" });
    await addUpload("阿里山.png");
    await addUpload("b.png", { altText: "阿里山神木", deletedAt: new Date() });
    await addUpload("c.png");

    expect(await names({ search: "阿里山" })).toEqual(["a.png", "阿里山.png"]);
  });

  it.each([
    ["%", "50% off"],
    ["_", "snake_case"],
    ["\\", "back\\slash"],
  ])("搜尋字串中的 %s 只比對字面", async (search, altText) => {
    await addUpload("hit.png", { altText });
    await addUpload("miss.png", { altText: "其他" });

    expect(await names({ search })).toEqual(["hit.png"]);
  });

  it("可只列出沒有替代文字的圖片", async () => {
    await addUpload("none.png");
    await addUpload("empty.png", { altText: "" });
    await addUpload("filled.png", { altText: "有" });
    await addUpload("doc.pdf", { mimeType: "application/pdf" });
    await addUpload("gone.png", { deletedAt: new Date() });

    expect(await names({ missingAlt: true })).toEqual(["empty.png", "none.png"]);
    expect(await names({ missingAlt: true, type: "application/pdf" })).toEqual([]);
  });

  it("更新媒體資訊只改指定欄位，清空存為 null，已刪除的不可更新", async () => {
    const live = await addUpload("live.png", { altText: "舊" });
    const gone = await addUpload("gone.png", { deletedAt: new Date() });

    expect(await mediaUseCases.updateUploadMetadata(live.id, { caption: "說明" })).toEqual({ ok: true });
    expect(await prisma.upload.findUnique({ where: { id: live.id } })).toMatchObject({ altText: "舊", caption: "說明" });
    await mediaUseCases.updateUploadMetadata(live.id, { altText: "" });
    expect(await prisma.upload.findUnique({ where: { id: live.id } })).toMatchObject({ altText: null });
    expect(await mediaUseCases.updateUploadMetadata(gone.id, { altText: "x" })).toEqual({ ok: false });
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
