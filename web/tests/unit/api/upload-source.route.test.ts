import { Readable } from "stream";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/uploads/[id]/source/route";
import { POST } from "@/app/api/uploads/route";
import { jsonError, requirePermission } from "@/lib/api-utils";
import { mediaUseCases } from "@/modules/media";

vi.mock("@/lib/api-utils", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api-utils")>(),
  requirePermission: vi.fn(),
}));
vi.mock("@/modules/media", () => ({ mediaUseCases: { openCropSource: vi.fn(), uploadFile: vi.fn() } }));
vi.mock("@/lib/server-queries", () => ({ mediaQueries: {} }));
vi.mock("@/env", () => ({ env: { UPLOAD_MAX_FILE_SIZE_MB: 1 } }));

const MB = 1024 * 1024;
const image = (size = 1, type = "image/png") => new File([new Uint8Array(size)], "a.png", { type });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost");
  vi.mocked(requirePermission).mockResolvedValue(null);
  vi.mocked(mediaUseCases.uploadFile).mockResolvedValue({ ok: true, id: "u1", src: "/api/files/u1" });
});

describe("GET /api/uploads/[id]/source", () => {
  const get = () => GET(new Request("http://localhost/api/uploads/u1/source"), { params: Promise.resolve({ id: "u1" }) });

  it("回傳原圖，不可快取", async () => {
    vi.mocked(mediaUseCases.openCropSource).mockResolvedValue({ ok: true, stream: Readable.from([Buffer.from("x")]), mimeType: "image/png" });
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.text()).toBe("x");
  });

  it("沒有上傳權限時不讀取原圖", async () => {
    vi.mocked(requirePermission).mockResolvedValue(jsonError("禁止存取", 403));
    expect((await get()).status).toBe(403);
    expect(requirePermission).toHaveBeenCalledWith("uploads:write");
    expect(mediaUseCases.openCropSource).not.toHaveBeenCalled();
  });

  it("找不到原圖時回 404", async () => {
    vi.mocked(mediaUseCases.openCropSource).mockResolvedValue({ ok: false });
    expect((await get()).status).toBe(404);
  });
});

describe("POST /api/uploads 的裁切原圖", () => {
  function post(fields: Record<string, File | string>) {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) body.set(key, value);
    return POST(new Request("http://localhost/api/uploads", { method: "POST", headers: { origin: "http://localhost" }, body }));
  }

  it("原圖可大於單檔上限，最多 20MB", async () => {
    expect((await post({ file: image(), source: image(20 * MB) })).status).toBe(200);
    expect(mediaUseCases.uploadFile).toHaveBeenCalledWith(expect.objectContaining({
      source: { buffer: expect.any(Buffer), mimeType: "image/png" },
    }));
    expect((await post({ file: image(), source: image(20 * MB + 1) })).status).toBe(413);
    expect((await post({ file: image(MB + 1), source: image() })).status).toBe(413);
  });

  it("裁切結果與原圖都必須是圖片", async () => {
    expect((await post({ file: image(), source: image(1, "application/pdf") })).status).toBe(415);
    expect((await post({ file: image(), source: image(1, "image/svg+xml") })).status).toBe(415);
    expect((await post({ file: image(1, "application/pdf"), sourceId: "u0" })).status).toBe(415);
    expect(mediaUseCases.uploadFile).not.toHaveBeenCalled();
  });

  it("重新裁切的圖片已被刪除時回 404", async () => {
    vi.mocked(mediaUseCases.uploadFile).mockResolvedValue({ ok: false, error: "source-not-found" });
    expect((await post({ file: image(), sourceId: "u0" })).status).toBe(404);
    expect(mediaUseCases.uploadFile).toHaveBeenCalledWith(expect.objectContaining({ source: { uploadId: "u0" } }));
  });
});
