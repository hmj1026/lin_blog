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
});
