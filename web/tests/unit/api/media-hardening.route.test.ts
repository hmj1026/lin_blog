import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET as getUpload } from "@/app/api/uploads/[id]/route";
import { POST as upload } from "@/app/api/uploads/route";
import { POST as importPosts } from "@/app/api/posts/import/route";
import { GET as getPost } from "@/app/api/posts/[id]/route";
import { mediaUseCases } from "@/modules/media";
import { postsUseCases } from "@/modules/posts";
import { postsQueries } from "@/lib/server-queries";
import { requirePermission } from "@/lib/api-utils";

vi.mock("@/lib/api-utils", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api-utils")>(),
  requirePermission: vi.fn(),
}));
vi.mock("@/modules/media", () => ({
  mediaUseCases: { uploadFile: vi.fn(), softDeleteUpload: vi.fn(), getUploadById: vi.fn(), getUploadDeletionImpact: vi.fn() },
}));
vi.mock("@/modules/posts", async () => ({
  postsUseCases: { importPosts: vi.fn() },
  isVisibleCategory: () => true,
  isReadablePost: (await import("@/modules/posts/domain/rules")).isReadablePost,
}));
vi.mock("@/lib/server-queries", () => ({ postsQueries: { getPostById: vi.fn() }, mediaQueries: {} }));
vi.mock("@/env", () => ({ env: { UPLOAD_MAX_FILE_SIZE_MB: 5 } }));

const ORIGIN = "http://localhost:3000";
const context = { params: Promise.resolve({ id: "x" }) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", ORIGIN);
  vi.mocked(requirePermission).mockResolvedValue(null);
});

describe("寫入端點只接受同源請求", () => {
  const cross = (path: string, method: string, body?: string) =>
    new Request(`${ORIGIN}${path}`, { method, headers: { origin: "https://evil.example" }, body });

  it.each([
    ["上傳", () => upload(cross("/api/uploads", "POST", "x"))],
    ["刪除媒體", () => DELETE(cross("/api/uploads/x", "DELETE"), context)],
    ["匯入文章", () => importPosts(cross("/api/posts/import", "POST", JSON.stringify({ posts: [{ slug: "a" }] })))],
  ])("%s拒絕跨站來源", async (_name, send) => {
    expect((await send()).status).toBe(403);
    expect(mediaUseCases.uploadFile).not.toHaveBeenCalled();
    expect(mediaUseCases.softDeleteUpload).not.toHaveBeenCalled();
    expect(postsUseCases.importPosts).not.toHaveBeenCalled();
  });
});

describe("GET /api/uploads/[id]?view=metadata", () => {
  const record = {
    id: "x", originalName: "a.png", storageKey: "uploads/secret.png", mimeType: "image/png", size: 1,
    visibility: "PUBLIC", deletedAt: null, createdAt: new Date(0), altText: "山", caption: null,
  };
  const read = () => getUpload(new Request(`${ORIGIN}/api/uploads/x?view=metadata`), context);

  it("只讀媒體資料，不掃描引用，也不帶出儲存位置", async () => {
    vi.mocked(mediaUseCases.getUploadById).mockResolvedValue(record as never);

    const json = await (await read()).json();

    expect(json.data.upload).toMatchObject({ altText: "山", src: "/api/files/x" });
    expect(json.data.upload).not.toHaveProperty("storageKey");
    expect(mediaUseCases.getUploadDeletionImpact).not.toHaveBeenCalled();
  });

  it.each([["不存在", null], ["已刪除", { ...record, deletedAt: new Date() }]])("%s時回 404", async (_name, found) => {
    vi.mocked(mediaUseCases.getUploadById).mockResolvedValue(found as never);

    expect((await read()).status).toBe(404);
  });
});

describe("GET /api/posts/[id] 給沒有 posts:write 的人", () => {
  const post = (publishedAt: Date | null) => ({
    id: "x", status: "PUBLISHED", deletedAt: null, publishedAt, categories: [], tags: [],
  });

  it.each([
    ["未到發布時間", new Date(Date.now() + 60_000), 404],
    ["已到發布時間", new Date(Date.now() - 60_000), 200],
  ])("%s的文章回 %s", async (_name, publishedAt, status) => {
    vi.mocked(requirePermission).mockResolvedValue(new Response(null, { status: 401 }) as never);
    vi.mocked(postsQueries.getPostById).mockResolvedValue(post(publishedAt) as never);

    expect((await getPost(new Request(`${ORIGIN}/api/posts/x`), context)).status).toBe(status);
  });
});
