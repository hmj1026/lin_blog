import { describe, it, expect, vi, beforeEach } from "vitest";
import { StorageError } from "@/modules/media/infrastructure/storage/adapter.interface";
import { Readable } from "stream";

// Hoist mocks for vi.mock factory
const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  s3ClientConstructor: vi.fn(),
}));

// Mock @aws-sdk/client-s3
vi.mock("@aws-sdk/client-s3", () => {
  return {
    S3Client: class MockS3Client {
      config: unknown;
      constructor(config?: unknown) {
        this.config = config;
        mocks.s3ClientConstructor(config);
      }
      send = mocks.send;
    },
    PutObjectCommand: class MockPutObjectCommand {
      constructor(public input: unknown) {}
    },
    GetObjectCommand: class MockGetObjectCommand {
      constructor(public input: unknown) {}
    },
    DeleteObjectCommand: class MockDeleteObjectCommand {
      constructor(public input: unknown) {}
    },
  };
});

// Import after mock
import { S3CompatibleStorageAdapter } from "@/modules/media/infrastructure/storage/s3-compatible.adapter";

describe("S3CompatibleStorageAdapter", () => {
  const config = {
    bucket: "test-bucket",
    accessKeyId: "test-key",
    secretAccessKey: "test-secret",
  };

  let adapter: S3CompatibleStorageAdapter;

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new S3CompatibleStorageAdapter(config);
  });

  describe("constructor", () => {
    it("should create adapter with default provider name", () => {
      expect(adapter.provider).toBe("s3");
    });

    it("should use custom provider name", () => {
      const r2Adapter = new S3CompatibleStorageAdapter({
        ...config,
        providerName: "r2",
      });
      expect(r2Adapter.provider).toBe("r2");
    });

    it("設定 R2 endpoint 時會傳入 endpoint 與 forcePathStyle", () => {
      const r2Adapter = new S3CompatibleStorageAdapter({
        ...config,
        endpoint: "https://test.r2.cloudflarestorage.com",
        providerName: "r2",
      });
      expect(r2Adapter.provider).toBe("r2");
      expect(mocks.s3ClientConstructor).toHaveBeenLastCalledWith(
        expect.objectContaining({
          endpoint: "https://test.r2.cloudflarestorage.com",
          forcePathStyle: true,
          region: "auto",
          credentials: {
            accessKeyId: "test-key",
            secretAccessKey: "test-secret",
          },
        })
      );
    });

    it("未指定 region 時預設使用 auto", () => {
      const defaultAdapter = new S3CompatibleStorageAdapter(config);
      expect(defaultAdapter.provider).toBe("s3");
      expect(mocks.s3ClientConstructor).toHaveBeenLastCalledWith(
        expect.objectContaining({
          region: "auto",
        })
      );
    });

    it("會將指定的 region 傳給 S3Client", () => {
      const customAdapter = new S3CompatibleStorageAdapter({ ...config, region: "us-west-2" });
      expect(customAdapter.provider).toBe("s3");
      expect(mocks.s3ClientConstructor).toHaveBeenLastCalledWith(
        expect.objectContaining({
          region: "us-west-2",
        })
      );
    });
  });

  describe("putObject", () => {
    it("should upload buffer successfully", async () => {
      mocks.send.mockResolvedValue({});
      const result = await adapter.putObject({
        key: "test/file.txt",
        body: Buffer.from("test content"),
        contentType: "text/plain",
      });

      expect(result.size).toBe(12);
      expect(mocks.send).toHaveBeenCalled();
      const command = mocks.send.mock.calls[0][0];
      expect(command.input).toEqual(
        expect.objectContaining({
          Bucket: "test-bucket",
          Key: "test/file.txt",
          ContentType: "text/plain",
        })
      );
    });

    it("should upload stream successfully", async () => {
      mocks.send.mockResolvedValue({});
      const stream = Readable.from([Buffer.from("stream content")]);
      const result = await adapter.putObject({
        key: "test/file.txt",
        body: stream,
        contentType: "text/plain",
      });

      expect(result.size).toBe(14);
    });

    it.each([
      {
        label: "403",
        error: { $metadata: { httpStatusCode: 403 }, message: "Forbidden" },
        expectedCode: "PERMISSION",
      },
      {
        label: "AccessDenied",
        error: { name: "AccessDenied", message: "Access Denied" },
        expectedCode: "PERMISSION",
      },
      {
        label: "503（500+）",
        error: { $metadata: { httpStatusCode: 503 }, message: "Service Unavailable" },
        expectedCode: "TEMPORARY",
      },
      {
        label: "TimeoutError",
        error: { name: "TimeoutError", message: "Request timeout" },
        expectedCode: "TEMPORARY",
      },
      {
        label: "其他未知錯誤",
        error: new Error("Unknown error"),
        expectedCode: "UNKNOWN",
      },
    ])("將 $label 轉為 $expectedCode", async ({ error, expectedCode }) => {
      mocks.send.mockRejectedValue(error);

      try {
        await adapter.putObject({
          key: "test.txt",
          body: Buffer.from("test"),
          contentType: "text/plain",
        });
        expect.fail("Should throw");
      } catch (e) {
        expect(e).toBeInstanceOf(StorageError);
        expect((e as StorageError).code).toBe(expectedCode);
      }
    });

    it("should return same error if already StorageError", async () => {
      const originalError = new StorageError("Original", "PERMISSION");
      mocks.send.mockRejectedValue(originalError);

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
  });

  describe("getObjectStream", () => {
    it("should get object stream successfully", async () => {
      const mockStream = Readable.from(["test content"]);
      mocks.send.mockResolvedValue({
        Body: mockStream,
        ContentType: "text/plain",
        ContentLength: 12,
      });

      const result = await adapter.getObjectStream({ key: "test/file.txt" });

      expect(result.stream).toBeDefined();
      expect(result.contentType).toBe("text/plain");
      expect(result.contentLength).toBe(12);
      const command = mocks.send.mock.calls[0][0];
      expect(command.input).toEqual(
        expect.objectContaining({
          Bucket: "test-bucket",
          Key: "test/file.txt",
        })
      );
    });

    it("should throw NOT_FOUND error when Body is empty", async () => {
      mocks.send.mockResolvedValue({ Body: null });

      try {
        await adapter.getObjectStream({ key: "test.txt" });
        expect.fail("Should throw");
      } catch (e) {
        expect(e).toBeInstanceOf(StorageError);
        expect((e as StorageError).code).toBe("NOT_FOUND");
      }
    });

    it.each([
      {
        label: "404",
        error: { $metadata: { httpStatusCode: 404 }, message: "Not Found" },
      },
      {
        label: "NoSuchKey",
        error: { name: "NoSuchKey", message: "The specified key does not exist" },
      },
    ])("將 $label 轉為 NOT_FOUND", async ({ error }) => {
      mocks.send.mockRejectedValue(error);

      try {
        await adapter.getObjectStream({ key: "nonexistent.txt" });
        expect.fail("Should throw");
      } catch (e) {
        expect(e).toBeInstanceOf(StorageError);
        expect((e as StorageError).code).toBe("NOT_FOUND");
      }
    });
  });

  describe("deleteObject", () => {
    it("should delete object successfully", async () => {
      mocks.send.mockResolvedValue({});

      await expect(
        adapter.deleteObject({ key: "test/file.txt" })
      ).resolves.toBeUndefined();

      const command = mocks.send.mock.calls[0][0];
      expect(command.input).toEqual(
        expect.objectContaining({
          Bucket: "test-bucket",
          Key: "test/file.txt",
        })
      );
    });

    it("should ignore NOT_FOUND errors", async () => {
      mocks.send.mockRejectedValue({
        name: "NoSuchKey",
        message: "Not found",
      });

      await expect(
        adapter.deleteObject({ key: "nonexistent.txt" })
      ).resolves.toBeUndefined();
    });

    it("should throw on PERMISSION errors", async () => {
      mocks.send.mockRejectedValue({
        $metadata: { httpStatusCode: 403 },
        message: "Forbidden",
      });

      await expect(adapter.deleteObject({ key: "test.txt" })).rejects.toThrow(
        StorageError
      );
    });
  });
});

describe("StorageError", () => {
  it("TEMPORARY errors should be retryable", () => {
    const error = new StorageError("Timeout", "TEMPORARY");
    expect(error.isRetryable).toBe(true);
    expect(error.code).toBe("TEMPORARY");
  });

  it("PERMISSION errors should not be retryable", () => {
    const error = new StorageError("Forbidden", "PERMISSION");
    expect(error.isRetryable).toBe(false);
  });

  it("NOT_FOUND errors should not be retryable", () => {
    const error = new StorageError("Not found", "NOT_FOUND");
    expect(error.isRetryable).toBe(false);
  });

  it("should preserve original error cause", () => {
    const cause = new Error("Original error");
    const error = new StorageError("Wrapped", "UNKNOWN", cause);
    expect(error.cause).toBe(cause);
  });
});
