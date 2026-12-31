import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "@/app/api/files/[id]/route";

vi.mock("@/lib/server-queries", () => ({
  mediaQueries: {
    getUploadById: vi.fn(),
  },
}));

vi.mock("@/modules/media", () => ({
  mediaUseCases: {
    openFileStream: vi.fn(),
    openImage: vi.fn(),
  },
}));

import { mediaQueries } from "@/lib/server-queries";
import { mediaUseCases } from "@/modules/media";

const get = (query = "", id = "1") =>
  GET(new Request(`http://localhost/api/files/${id}${query}`), { params: Promise.resolve({ id }) });

describe("GET /api/files/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("serves a PUBLIC file without auth", async () => {
    (mediaQueries.getUploadById as any).mockResolvedValue({
      visibility: "PUBLIC",
      deletedAt: null,
      storageKey: "k1",
      mimeType: "image/png",
    });
    (mediaUseCases.openFileStream as any).mockResolvedValue({
      ok: true,
      stream: new ReadableStream(),
      contentType: "image/png",
      contentLength: 3,
    });

    const res = await get();
    expect(res.status).toBe(200);
    expect(mediaUseCases.openFileStream).toHaveBeenCalledWith("k1");
    expect(mediaUseCases.openImage).not.toHaveBeenCalled();
  });

  it.each(["", "?w=480"])("denies a non-PUBLIC file and returns no content (%s)", async (query) => {
    (mediaQueries.getUploadById as any).mockResolvedValue({
      visibility: "PRIVATE",
      deletedAt: null,
      storageKey: "k1",
      mimeType: "image/png",
    });

    const res = await get(query);
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control") ?? "").not.toContain("public");
    expect(mediaUseCases.openFileStream).not.toHaveBeenCalled();
    expect(mediaUseCases.openImage).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing file id", async () => {
    (mediaQueries.getUploadById as any).mockResolvedValue(null);

    const res = await get("", "missing");
    expect(res.status).toBe(404);
  });

  it("已刪除的圖片連同各種尺寸都讀不到", async () => {
    (mediaQueries.getUploadById as any).mockResolvedValue({ visibility: "PUBLIC", deletedAt: new Date(), storageKey: "k1", mimeType: "image/png" });

    expect((await get("?w=480")).status).toBe(404);
    expect(mediaUseCases.openImage).not.toHaveBeenCalled();
  });
});

describe("GET /api/files/[id]?w= 的寬度", () => {
  const upload = { id: "1", visibility: "PUBLIC", deletedAt: null, storageKey: "k1", mimeType: "image/png" };
  beforeEach(() => {
    vi.clearAllMocks();
    (mediaQueries.getUploadById as any).mockResolvedValue(upload);
  });

  it.each([480, 960, 1600])("提供 %i 寬的圖片並可長期快取", async (width) => {
    (mediaUseCases.openImage as any).mockResolvedValue({ ok: true, stream: new ReadableStream(), contentType: "image/webp", degraded: false });

    const res = await get(`?w=${width}`);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(mediaUseCases.openImage).toHaveBeenCalledWith(upload, width);
  });

  it.each(["500", "0480", "480.0", "4.8e2", "-480", "", "abc", "480&w=960", "480&w=480"])("拒絕 w=%s 且不產生檔案", async (value) => {
    expect((await get(`?w=${value}`)).status).toBe(400);
    expect(mediaUseCases.openImage).not.toHaveBeenCalled();
    expect(mediaUseCases.openFileStream).not.toHaveBeenCalled();
  });

  it("轉檔失敗而提供原圖時只短暫快取，之後可重試", async () => {
    (mediaUseCases.openImage as any).mockResolvedValue({ ok: true, stream: new ReadableStream(), contentType: "image/png", degraded: true });

    const res = await get("?w=480");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
  });

  it("原檔遺失時回 404", async () => {
    (mediaUseCases.openImage as any).mockResolvedValue({ ok: false, reason: "not-found" });
    expect((await get("?w=480")).status).toBe(404);
  });
});
