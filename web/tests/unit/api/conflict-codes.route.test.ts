import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "@/app/api/posts/[id]/route";
import { DeletedMediaReferenceError } from "@/lib/media-reference-lock";
import { postsUseCases } from "@/modules/posts";
import { Request } from "./helpers/same-origin-request";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn().mockResolvedValue({ user: { id: "u" } }) }));
vi.mock("@/lib/api-utils", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api-utils")>(),
  requirePermission: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));
vi.mock("@/modules/posts", () => ({ postsUseCases: { updatePostWithVersion: vi.fn() }, isVisibleCategory: () => true }));

const save = async () => {
  const response = await PUT(new Request("http://localhost/api/posts/1", {
    method: "PUT", body: JSON.stringify({ slug: "p", title: "t", excerpt: "e", content: "c" }),
  }), { params: Promise.resolve({ id: "1" }) });
  return { status: response.status, body: await response.json() };
};

beforeEach(() => vi.clearAllMocks());

describe("PUT /api/posts/[id] 的 409 代碼", () => {
  it("版本衝突", async () => {
    vi.mocked(postsUseCases.updatePostWithVersion).mockResolvedValue({ ok: false, reason: "conflict" });

    expect(await save()).toMatchObject({ status: 409, body: { code: "VERSION_CONFLICT" } });
  });

  it("文章目前公開中，訊息說明要重新載入", async () => {
    vi.mocked(postsUseCases.updatePostWithVersion).mockResolvedValue({ ok: false, reason: "public" });

    expect(await save()).toMatchObject({ status: 409, body: { code: "VERSION_CONFLICT", message: expect.stringMatching(/公開中.*重新載入/) } });
  });

  it("引用的圖片已刪除", async () => {
    vi.mocked(postsUseCases.updatePostWithVersion).mockRejectedValue(new DeletedMediaReferenceError(["u1"]));

    expect(await save()).toMatchObject({ status: 409, body: { code: "MEDIA_DELETED" } });
  });
});
