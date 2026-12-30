import { Readable } from "stream";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/files/[id]/route";
import { POST } from "@/app/api/uploads/route";
import { mediaUseCases } from "@/modules/media";
import { mediaQueries } from "@/lib/server-queries";

vi.mock("@/lib/api-utils", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api-utils")>(),
  requirePermission: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/modules/media", () => ({ mediaUseCases: { openFileStream: vi.fn(), uploadFile: vi.fn() } }));
vi.mock("@/lib/server-queries", () => ({ mediaQueries: { getUploadById: vi.fn() } }));
vi.mock("@/env", () => ({ env: { UPLOAD_MAX_FILE_SIZE_MB: 5 } }));

const CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(mediaUseCases.uploadFile).mockResolvedValue({ ok: true, id: "u1", src: "/api/files/u1" });
});

/** stored 是資料庫的類型，reported 是儲存服務回報的類型。 */
async function serve(stored: string, reported?: string) {
  vi.mocked(mediaQueries.getUploadById).mockResolvedValue({
    visibility: "PUBLIC", deletedAt: null, storageKey: "k", mimeType: stored,
  } as never);
  vi.mocked(mediaUseCases.openFileStream).mockResolvedValue({ ok: true, stream: Readable.from(["x"]), contentType: reported });
  const { headers } = await GET(new Request("http://localhost/api/files/u1"), { params: Promise.resolve({ id: "u1" }) });
  return {
    type: headers.get("content-type"),
    disposition: headers.get("content-disposition"),
    csp: headers.get("content-security-policy"),
    nosniff: headers.get("x-content-type-options"),
  };
}

describe("GET /api/files/[id] 的回應標頭（含既有檔案）", () => {
  it.each([
    "image/png", "image/jpeg", "image/gif", "image/webp", "image/avif",
  ])("%s 可直接開啟並加上沙箱政策", async (type) => {
    expect(await serve(type)).toEqual({ type, disposition: null, csp: CSP, nosniff: "nosniff" });
  });

  // 瀏覽器以 <video> 頁面開啟影音，需要能讀取同一個網址
  it.each(["video/mp4", "video/webm", "video/quicktime", "audio/mpeg"])("%s 可直接播放，仍不允許指令碼", async (type) => {
    const headers = await serve(type);

    expect(headers).toEqual({
      type, disposition: null, nosniff: "nosniff",
      csp: "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; sandbox allow-same-origin",
    });
    expect(headers.csp).not.toContain("allow-scripts");
  });

  it("PDF 可直接開啟，不加沙箱以免內建檢視器失效", async () => {
    expect(await serve("application/pdf")).toMatchObject({ type: "application/pdf", disposition: null, csp: null });
  });

  it.each([
    ["IMAGE/PNG", "image/png"],
    ["image/webp; charset=utf-8", "image/webp"],
  ])("%j 正規化為 %s", async (stored, type) => {
    expect(await serve(stored)).toMatchObject({ type, disposition: null });
  });

  it.each([
    "text/html", "TEXT/HTML; charset=utf-8", "application/xhtml+xml", "text/xml", "application/xml",
    "image/x+xml", "text/javascript", "text/plain", "image/png, text/html", "not a type", "",
  ])("%j 只能下載，不以原類型送出", async (stored) => {
    expect(await serve(stored)).toEqual({
      type: "application/octet-stream", disposition: 'attachment; filename="download"', csp: CSP, nosniff: "nosniff",
    });
  });

  it.each(["image/svg+xml", "IMAGE/SVG+XML;charset=utf-8"])("%s 保留圖片類型但只能下載", async (stored) => {
    expect(await serve(stored)).toMatchObject({
      type: "image/svg+xml", disposition: 'attachment; filename="download"', csp: CSP,
    });
  });

  it.each(["image/bmp", "audio/wav", "video/ogg"])("白名單外的媒體類型 %s 只能下載", async (stored) => {
    expect(await serve(stored)).toMatchObject({ type: stored, disposition: 'attachment; filename="download"' });
  });

  it("以實際送出的類型判斷，儲存服務回報的類型優先", async () => {
    expect(await serve("image/png", "text/html")).toMatchObject({
      type: "application/octet-stream", disposition: 'attachment; filename="download"',
    });
  });
});

describe("POST /api/uploads 的類型限制", () => {
  const upload = (type: string) => {
    const file = { type, name: "f", size: 1, arrayBuffer: async () => new ArrayBuffer(1) };
    Object.setPrototypeOf(file, File.prototype);
    return POST({
      url: "http://localhost/api/uploads",
      headers: new Headers({ origin: "http://localhost" }),
      formData: async () => ({ get: (key: string) => key === "file" ? file : null }),
    } as never);
  };

  it.each([
    ["image/png", "image/png"],
    ["IMAGE/JPEG; q=1", "image/jpeg"],
    ["image/svg+xml", "image/svg+xml"],
    ["video/mp4", "video/mp4"],
    ["audio/mpeg", "audio/mpeg"],
    ["application/PDF", "application/pdf"],
  ])("接受 %s，存入正規化後的 %s", async (type, stored) => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost");

    expect((await upload(type)).status).toBe(200);
    expect(mediaUseCases.uploadFile).toHaveBeenCalledWith(expect.objectContaining({ mimeType: stored }));
  });

  it.each(["text/html", "application/xhtml+xml", "text/plain", "application/octet-stream", "image/", "image/png, text/html", ""])(
    "拒絕 %j",
    async (type) => {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost");

      const response = await upload(type);

      expect(response.status).toBe(415);
      expect((await response.json()).message).toBe("只接受圖片、影片、音訊與 PDF 檔案");
      expect(mediaUseCases.uploadFile).not.toHaveBeenCalled();
    },
  );
});
