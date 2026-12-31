import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { mediaUseCases } from "@/modules/media";
import { InMemoryStorageAdapter, resetStorageAdapter, setStorageAdapter } from "@/modules/media/infrastructure/storage";

const prisma = createTestPrismaClient();

async function read(id: string) {
  const result = await mediaUseCases.openCropSource(id);
  if (!result.ok) return null;
  return new Response(result.stream as ReadableStream).text();
}

describe("裁切原圖（資料庫）", () => {
  beforeEach(async () => {
    setStorageAdapter(new InMemoryStorageAdapter());
    await truncateAll(prisma);
  });
  afterAll(async () => {
    resetStorageAdapter();
    await prisma.$disconnect();
  });

  const crop = (text: string) => ({ buffer: Buffer.from(text), mimeType: "image/bmp", originalName: "a.bmp" });

  it("多次裁切共用同一張原圖，刪除其中一張不影響其他張", async () => {
    const first = await mediaUseCases.uploadFile({ ...crop("c1"), source: { buffer: Buffer.from("original"), mimeType: "image/bmp" } });
    if (!first.ok) throw new Error("上傳失敗");
    await mediaUseCases.updateUploadMetadata(first.id, { altText: "山景" });
    const second = await mediaUseCases.uploadFile({ ...crop("c2"), source: { uploadId: first.id } });
    if (!second.ok) throw new Error("上傳失敗");

    await mediaUseCases.softDeleteUpload(first.id);

    expect(await read(first.id)).toBeNull();
    expect(await read(second.id)).toBe("original");
    expect(await prisma.upload.findUnique({ where: { id: second.id } })).toMatchObject({ altText: "山景", originalName: "a.bmp" });
  });

  it("升級前的圖片在第一次請求縮圖時補上寬高，已刪除的不更新", async () => {
    const png = await sharp({ create: { width: 1200, height: 600, channels: 3, background: "red" } }).png().toBuffer();
    const uploaded = await mediaUseCases.uploadFile({ buffer: png, mimeType: "image/png", originalName: "a.png" });
    if (!uploaded.ok) throw new Error("上傳失敗");
    const where = { id: uploaded.id };
    expect(await prisma.upload.findUnique({ where })).toMatchObject({ width: 1200, height: 600 });

    await prisma.upload.update({ where, data: { width: null, height: null } });
    const old = (await mediaUseCases.getUploadById(uploaded.id))!;
    expect(await mediaUseCases.openImage(old, 480)).toMatchObject({ ok: true, contentType: "image/webp" });
    expect(await prisma.upload.findUnique({ where })).toMatchObject({ width: 1200, height: 600 });

    await prisma.upload.update({ where, data: { width: null, height: null, deletedAt: new Date() } });
    await mediaUseCases.openImage(old, 960);
    expect(await prisma.upload.findUnique({ where })).toMatchObject({ width: null, height: null });
  });

  it("升級前的圖片以本身作為原圖", async () => {
    const old = await mediaUseCases.uploadFile(crop("old"));
    if (!old.ok) throw new Error("上傳失敗");
    expect(await prisma.upload.findUnique({ where: { id: old.id } })).toMatchObject({ sourceStorageKey: null, sourceMimeType: null });
    expect(await read(old.id)).toBe("old");
  });
});
