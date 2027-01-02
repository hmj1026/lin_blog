import { describe, expect, it, vi, beforeEach } from "vitest";
import { StorageError } from "@/modules/media/infrastructure/storage/adapter.interface";
import { Readable } from "stream";

// Mock file and bucket before importing adapter
const mockFile = {
  save: vi.fn(),
  exists: vi.fn(),
  getMetadata: vi.fn(),
  createReadStream: vi.fn(),
  delete: vi.fn(),
};

const mockBucket = {
  file: vi.fn(() => mockFile),
};

const mockStorage = {
  bucket: vi.fn(() => mockBucket),
};

const mocks = vi.hoisted(() => ({
  storageConstructor: vi.fn(),
}));

// Mock @google-cloud/storage
vi.mock("@google-cloud/storage", () => ({
  Storage: class MockStorage {
    constructor(options?: unknown) {
      mocks.storageConstructor(options);
      return mockStorage;
    }
  },
}));

// Import after mock
import { GcsStorageAdapter } from "@/modules/media/infrastructure/storage/gcs.adapter";

describe("GcsStorageAdapter", () => {
  const config = {
    bucket: "test-bucket",
    projectId: "test-project",
    clientEmail: "test@project.iam.gserviceaccount.com",
    privateKey: "-----BEGIN PRIVATE KEY-----\\ntest\\n-----END PRIVATE KEY-----",
  };

  let adapter: GcsStorageAdapter;

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new GcsStorageAdapter(config);
  });

  describe("constructor", () => {
    it("should create adapter with config", () => {
      expect(adapter.provider).toBe("gcs");
    });

    it("會將私鑰中的跳脫換行轉換為實際換行", () => {
      new GcsStorageAdapter({
        ...config,
        privateKey: "key\\nwith\\nnewlines",
      });
      expect(mocks.storageConstructor).toHaveBeenLastCalledWith(
        expect.objectContaining({
          projectId: "test-project",
          credentials: {
            client_email: "test@project.iam.gserviceaccount.com",
            private_key: "key\nwith\nnewlines",
          },
        })
      );
    });
  });

  describe("putObject", () => {
    it("should upload buffer successfully", async () => {
      mockFile.save.mockResolvedValue(undefined);

      const result = await adapter.putObject({
        key: "test/file.txt",
        body: Buffer.from("test content"),
        contentType: "text/plain",
      });

      expect(result.size).toBe(12);
      expect(mockFile.save).toHaveBeenCalled();
    });

    it("should upload stream successfully", async () => {
      mockFile.save.mockResolvedValue(undefined);

      const stream = Readable.from([Buffer.from("stream content")]);
      const result = await adapter.putObject({
        key: "test/file.txt",
        body: stream,
        contentType: "text/plain",
      });

      expect(result.size).toBe(14);
    });

    it("should throw StorageError on failure", async () => {
      mockFile.save.mockRejectedValue(new Error("Upload failed"));

      await expect(
        adapter.putObject({
          key: "test/file.txt",
          body: Buffer.from("test"),
          contentType: "text/plain",
        })
      ).rejects.toThrow(StorageError);
    });

    it.each([
      { label: "403 權限錯誤", error: { code: 403, message: "Forbidden" }, expectedCode: "PERMISSION" },
      { label: "401 權限錯誤", error: { code: 401, message: "Unauthorized" }, expectedCode: "PERMISSION" },
      { label: "404 找不到錯誤", error: { code: 404, message: "Not found" }, expectedCode: "NOT_FOUND" },
      { label: "ENOENT 錯誤", error: { code: "ENOENT", message: "Not found" }, expectedCode: "NOT_FOUND" },
    ])("將 $label 轉為 $expectedCode", async ({ error, expectedCode }) => {
      mockFile.save.mockRejectedValue(error);

      try {
        await adapter.putObject({
          key: "test/file.txt",
          body: Buffer.from("test"),
          contentType: "text/plain",
        });
        expect.fail("Should throw");
      } catch (e) {
        expect(e).toBeInstanceOf(StorageError);
        expect((e as StorageError).code).toBe(expectedCode);
      }
    });
  });

  describe("getObjectStream", () => {
    it("should get object stream successfully", async () => {
      mockFile.exists.mockResolvedValue([true]);
      mockFile.getMetadata.mockResolvedValue([
        { contentType: "text/plain", size: "100" },
      ]);
      mockFile.createReadStream.mockReturnValue(Readable.from(["test"]));

      const result = await adapter.getObjectStream({ key: "test/file.txt" });

      expect(result.contentType).toBe("text/plain");
      expect(result.contentLength).toBe(100);
      expect(result.stream).toBeDefined();
    });

    it("should handle missing size in metadata", async () => {
      mockFile.exists.mockResolvedValue([true]);
      mockFile.getMetadata.mockResolvedValue([{ contentType: "text/plain" }]);
      mockFile.createReadStream.mockReturnValue(Readable.from(["test"]));

      const result = await adapter.getObjectStream({ key: "test/file.txt" });

      expect(result.contentLength).toBeUndefined();
    });

    it("should throw NOT_FOUND error when object does not exist", async () => {
      mockFile.exists.mockResolvedValue([false]);

      try {
        await adapter.getObjectStream({ key: "nonexistent.txt" });
        expect.fail("Should throw");
      } catch (e) {
        expect(e).toBeInstanceOf(StorageError);
        expect((e as StorageError).code).toBe("NOT_FOUND");
      }
    });

    it.each([
      { label: "503 錯誤", error: { code: 503, message: "Service unavailable" } },
      { label: "500 錯誤", error: { code: 500, message: "Internal error" } },
      { label: "ETIMEDOUT 錯誤", error: { code: "ETIMEDOUT", message: "Timeout" } },
      { label: "ECONNRESET 錯誤", error: { code: "ECONNRESET", message: "Connection reset" } },
    ])("將 $label 轉為 TEMPORARY", async ({ error }) => {
      mockFile.exists.mockRejectedValue(error);

      try {
        await adapter.getObjectStream({ key: "test.txt" });
        expect.fail("Should throw");
      } catch (e) {
        expect(e).toBeInstanceOf(StorageError);
        expect((e as StorageError).code).toBe("TEMPORARY");
      }
    });
  });

  describe("deleteObject", () => {
    it("should delete object successfully", async () => {
      mockFile.delete.mockResolvedValue(undefined);

      await expect(
        adapter.deleteObject({ key: "test/file.txt" })
      ).resolves.toBeUndefined();
      expect(mockFile.delete).toHaveBeenCalledWith({ ignoreNotFound: true });
    });

    it("should not throw on not found errors", async () => {
      const notFoundError = new StorageError("Not found", "NOT_FOUND");
      mockFile.delete.mockRejectedValue(notFoundError);

      await expect(
        adapter.deleteObject({ key: "nonexistent.txt" })
      ).resolves.toBeUndefined();
    });

    it("should throw on permission errors", async () => {
      mockFile.delete.mockRejectedValue({ code: 403, message: "Forbidden" });

      await expect(
        adapter.deleteObject({ key: "test.txt" })
      ).rejects.toThrow(StorageError);
    });
  });

  describe("toStorageError", () => {
    it("should return same error if already StorageError", async () => {
      const originalError = new StorageError("Original", "PERMISSION");
      mockFile.save.mockRejectedValue(originalError);

      try {
        await adapter.putObject({
          key: "test.txt",
          body: Buffer.from("test"),
          contentType: "text/plain",
        });
        expect.fail("Should throw");
      } catch (e) {
        expect(e).toBe(originalError);
      }
    });

    it("should handle error without message", async () => {
      mockFile.save.mockRejectedValue({ code: 999 });

      try {
        await adapter.putObject({
          key: "test.txt",
          body: Buffer.from("test"),
          contentType: "text/plain",
        });
        expect.fail("Should throw");
      } catch (e) {
        expect(e).toBeInstanceOf(StorageError);
        expect((e as StorageError).message).toBe("putObject failed");
        expect((e as StorageError).code).toBe("UNKNOWN");
      }
    });
  });
});
