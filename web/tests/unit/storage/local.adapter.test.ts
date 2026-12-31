import { describe, it, expect, vi, beforeEach } from "vitest";
import { LocalStorageAdapter } from "@/modules/media/infrastructure/storage/local.adapter";
import { StorageError } from "@/modules/media/infrastructure/storage/adapter.interface";
import * as fs from "fs";
import * as fsp from "fs/promises";
import path from "path";
import { Readable } from "stream";

vi.mock("fs", () => ({
  createReadStream: vi.fn(),
  existsSync: vi.fn(),
}));

vi.mock("fs/promises", () => ({
  mkdir: vi.fn(),
  writeFile: vi.fn(),
  rename: vi.fn(),
  unlink: vi.fn(),
  rm: vi.fn(async () => {}),
  stat: vi.fn(),
}));

describe("LocalStorageAdapter", () => {
  const rootDir = path.join(process.cwd(), "storage");
  let adapter: LocalStorageAdapter;

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new LocalStorageAdapter();
  });

  describe("putObject", () => {
    it("writes buffer to file", async () => {
      const buffer = Buffer.from("test");
      await adapter.putObject({ key: "test.txt", body: buffer, contentType: "text/plain" });

      expect(fsp.mkdir).toHaveBeenCalledWith(rootDir, { recursive: true });
      const [partial, written] = vi.mocked(fsp.writeFile).mock.calls[0];
      expect(partial).not.toBe(path.join(rootDir, "test.txt"));
      expect(written).toBe(buffer);
      expect(fsp.rename).toHaveBeenCalledWith(partial, path.join(rootDir, "test.txt"));
    });

    it("writes stream to file", async () => {
      const stream = Readable.from(["test"]);
      await adapter.putObject({ key: "stream.txt", body: stream, contentType: "text/plain" });

      expect(fsp.writeFile).toHaveBeenCalledWith(expect.any(String), expect.any(Buffer));
      expect(fsp.rename).toHaveBeenCalledWith(expect.any(String), path.join(rootDir, "stream.txt"));
    });

    it("prevents path traversal", async () => {
      await expect(
        adapter.putObject({ key: "../hack.txt", body: Buffer.from("hack"), contentType: "text/plain" })
      ).rejects.toThrow(StorageError);
    });

    it.each(["writeFile", "rename"] as const)("%s 失敗時清掉自己的暫存檔，仍拋出原本的錯誤", async (step) => {
      const cause = new Error("Disk full");
      vi.mocked(fsp[step]).mockRejectedValueOnce(cause);
      const error = await adapter.putObject({ key: "test.txt", body: Buffer.from("test"), contentType: "text/plain" }).catch((e) => e);
      expect(error.message).toContain("Failed to write object");
      expect(error.cause).toBe(cause);
      expect(fsp.rm).toHaveBeenCalledExactlyOnceWith(vi.mocked(fsp.writeFile).mock.calls[0][0], { force: true });
    });

    it("暫存檔也清不掉時記錄，仍拋出原本的錯誤", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const cause = new Error("Disk full");
      vi.mocked(fsp.writeFile).mockRejectedValueOnce(cause);
      vi.mocked(fsp.rm).mockRejectedValueOnce(new Error("Read only"));
      const error = await adapter.putObject({ key: "test.txt", body: Buffer.from("test"), contentType: "text/plain" }).catch((e) => e);
      expect(error.message).toContain("Failed to write object");
      expect(error.cause).toBe(cause);
      expect(log).toHaveBeenCalled();
      log.mockRestore();
    });
  });

  describe("getObjectStream", () => {
    it("returns stream if file exists", async () => {
      (fs.existsSync as any).mockReturnValue(true);
      (fsp.stat as any).mockResolvedValue({ size: 100 });
      const mockStream = new Readable();
      (fs.createReadStream as any).mockReturnValue(mockStream);

      const result = await adapter.getObjectStream({ key: "test.txt" });

      expect(result.stream).toBe(mockStream);
      expect(result.contentLength).toBe(100);
    });

    it("throws NOT_FOUND if file missing", async () => {
      (fs.existsSync as any).mockReturnValue(false);
      await expect(adapter.getObjectStream({ key: "missing.txt" })).rejects.toThrow(/Object not found/);
    });

    it("handles read errors", async () => {
      (fs.existsSync as any).mockReturnValue(true);
      (fsp.stat as any).mockRejectedValue(new Error("Permission denied"));
      await expect(adapter.getObjectStream({ key: "test.txt" })).rejects.toThrow("Failed to read object");
    });
  });

  describe("deleteObject", () => {
    it("deletes existing file", async () => {
      (fs.existsSync as any).mockReturnValue(true);
      await adapter.deleteObject({ key: "test.txt" });
      expect(fsp.unlink).toHaveBeenCalledWith(path.join(rootDir, "test.txt"));
    });

    it("ignores missing file", async () => {
      (fs.existsSync as any).mockReturnValue(false);
      await adapter.deleteObject({ key: "missing.txt" });
      expect(fsp.unlink).not.toHaveBeenCalled();
    });

    it("handles delete errors", async () => {
      (fs.existsSync as any).mockReturnValue(true);
      (fsp.unlink as any).mockRejectedValue(new Error("Locked"));
      await expect(adapter.deleteObject({ key: "test.txt" })).rejects.toThrow("Failed to delete object");
    });
  });
});
