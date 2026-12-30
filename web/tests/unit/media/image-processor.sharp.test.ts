import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { processImage } from "@/modules/media/infrastructure/image-processor";

// 使用真正的 sharp：processImage 失敗時會退回原檔，只用 mock 測不出升級造成的壓縮失效。
describe("processImage（實際 sharp）", () => {
  it.each(["jpeg", "png", "webp", "avif"] as const)(
    "將過寬的 %s 縮小並轉為 WebP",
    async (format) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const source = await sharp({
        create: { width: 400, height: 200, channels: 3, background: "#336699" },
      })
        .toFormat(format)
        .toBuffer();

      const result = await processImage(source, `image/${format}`, {
        enabled: true,
        maxWidth: 100,
        quality: 80,
      });
      const metadata = await sharp(result.buffer).metadata();

      expect(warn).not.toHaveBeenCalled();
      expect(result.mimeType).toBe("image/webp");
      expect(metadata).toMatchObject({ format: "webp", width: 100, height: 50 });
      warn.mockRestore();
    },
  );

  it.each([
    [160, 80, 80, 160],
    [80, 160, 100, 50],
  ])("以轉正後的寬度處理方向 6 的 %i×%i JPEG", async (width, height, outputWidth, outputHeight) => {
    const source = await sharp({
      create: { width, height, channels: 3, background: "blue" },
    })
      .composite([{ input: { create: { width: width / 2, height, channels: 3, background: "red" } }, left: 0, top: 0 }])
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const result = await processImage(source, "image/jpeg", { enabled: true, maxWidth: 100, quality: 85 });
    const image = sharp(result.buffer);
    expect(await image.metadata()).toMatchObject({ format: "webp", width: outputWidth, height: outputHeight });

    // 順時針轉正後，左紅右藍應變成上紅下藍。
    const pixels = await image.raw().toBuffer();
    const offset = (row: number) => (row * outputWidth + outputWidth / 2) * 3;
    expect(pixels[offset(10)]).toBeGreaterThan(220);
    expect(pixels[offset(outputHeight - 10) + 2]).toBeGreaterThan(220);
  });
});
