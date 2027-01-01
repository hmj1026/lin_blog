import { describe, expect, it, vi, beforeEach } from "vitest";

// Mock sharp before importing the module
vi.mock("sharp", () => {
  const mockSharp = vi.fn(() => ({
    autoOrient: vi.fn().mockReturnThis(),
    resize: vi.fn().mockReturnThis(),
    webp: vi.fn().mockReturnThis(),
    toBuffer: vi.fn().mockResolvedValue({ data: Buffer.from("compressed-image"), info: { width: 10, height: 5 } }),
  }));
  return { default: mockSharp };
});

import {
  processImage,
  isSupportedImageType,
  type ImageProcessorOptions,
} from "@/modules/media/infrastructure/image-processor";

describe("Image Processor", () => {
  const defaultOptions: ImageProcessorOptions = {
    enabled: true,
    maxWidth: 1920,
    quality: 85,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("isSupportedImageType", () => {
    it.each([
      ["image/jpeg", true],
      ["image/jpg", true],
      ["image/png", true],
      ["image/webp", true],
      ["application/pdf", false],
      ["text/plain", false],
    ])("%s -> %s", (mimeType, expected) => {
      expect(isSupportedImageType(mimeType)).toBe(expected);
    });
  });

  describe("processImage", () => {
    it("壓縮功能關閉時直接回傳原始 buffer", async () => {
      const buffer = Buffer.from("original-image");
      const mimeType = "image/jpeg";

      const result = await processImage(buffer, mimeType, {
        ...defaultOptions,
        enabled: false,
      });

      expect(result.buffer).toBe(buffer);
      expect(result.mimeType).toBe(mimeType);
    });

    it("非圖片類型直接回傳原始 buffer", async () => {
      const buffer = Buffer.from("pdf-content");
      const mimeType = "application/pdf";

      const result = await processImage(buffer, mimeType, defaultOptions);

      expect(result.buffer).toBe(buffer);
      expect(result.mimeType).toBe(mimeType);
    });
  });
});
