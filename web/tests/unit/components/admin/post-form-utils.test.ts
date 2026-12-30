import { describe, it, expect, vi, beforeEach } from "vitest";
import { formatPreviewTime, parseJson } from "@/components/admin/post-form/utils";

describe("post-form utils", () => {
  describe("formatPreviewTime", () => {
    it.each([
      ["14:30:45", "24h", "2024-01-15 14:30:45"],
      ["14:30:45", "12h", "2024-01-15 02:30:45 PM"],
      ["09:05:03", "12h", "2024-01-15 09:05:03 AM"],
      ["00:00:00", "12h", "2024-01-15 12:00:00 AM"],
      ["12:00:00", "12h", "2024-01-15 12:00:00 PM"],
    ] as const)("台北時間 %s 以 %s 顯示", (time, format, expected) => {
      expect(formatPreviewTime(new Date(`2024-01-15T${time}+08:00`), format)).toBe(expected);
    });
  });

  describe("parseJson", () => {
    it("should parse response json", async () => {
      const mockResponse = {
        json: vi.fn().mockResolvedValue({ success: true, data: { id: "1" } }),
      } as unknown as Response;

      const result = await parseJson(mockResponse);
      expect(result).toEqual({ success: true, data: { id: "1" } });
    });
  });
});
