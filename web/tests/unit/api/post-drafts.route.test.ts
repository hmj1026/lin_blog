import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, PUT } from "@/app/api/posts/[id]/draft/route";
import { POST as publish } from "@/app/api/posts/[id]/draft/publish/route";
import { POST as withdrawRoute } from "@/app/api/posts/[id]/withdraw/route";
import { getSession } from "@/lib/auth";
import { ApiException, PublicContentChanged } from "@/lib/errors";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { postDraftUseCases } from "@/modules/posts";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));

const origin = "http://localhost";
const SECRET = "未公開數字 +999";
const updatedAt = new Date("2026-12-31T00:00:00Z");
const params = { params: Promise.resolve({ id: "p1" }) };
const signIn = (...permissions: string[]) => vi.mocked(getSession).mockResolvedValue(
  permissions.length ? { user: { id: "u1", roleId: "r1", permissions: ["admin:access", ...permissions] } } as never : null,
);
const request = (method: string, body: unknown, source = origin) =>
  new Request(`${origin}/api/posts/p1/draft`, { method, headers: { origin: source }, body: JSON.stringify(body) });
const save = (source?: string) => PUT(request("PUT", { content: { title: SECRET }, revision: 0 }, source), params);
const discard = (source?: string) => DELETE(request("DELETE", { revision: 3 }, source), params);
const send = (source?: string) => publish(request("POST", { revision: 3 }, source), params);
const withdraw = (source?: string) => withdrawRoute(request("POST", {}, source), params);
const read = () => GET(new Request(`${origin}/api/posts/p1/draft`), params);
const all = async (source?: string) => [await save(source), await discard(source), await send(source), await withdraw(source)];

describe("文章未發布變更 API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", origin);
    vi.spyOn(postDraftUseCases, "save").mockResolvedValue(
      { content: { title: SECRET }, revision: 3, editorName: "小編", updatedAt, basePublicUpdatedAt: updatedAt } as never,
    );
    vi.spyOn(postDraftUseCases, "get").mockResolvedValue({ content: { title: SECRET }, revision: 3, editorName: "小編", updatedAt } as never);
    vi.spyOn(postDraftUseCases, "discard").mockResolvedValue(undefined);
    vi.spyOn(postDraftUseCases, "withdrawOne").mockResolvedValue([
      { action: "post.unpublished", summary: { scope: "ARTICLE", fromStatus: "PUBLISHED", toStatus: "DRAFT" } },
    ]);
    vi.spyOn(postDraftUseCases, "publish").mockResolvedValue({
      publicRevision: 9, publishedAt: updatedAt, scope: "CASE", changedFields: ["slug", "metrics"], skippedCategories: ["舊分類"], skippedTags: [],
      changes: [{ action: "post.slug_changed", summary: { scope: "CASE" } }],
    });
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["未登入", [], 401],
    ["沒有權限", ["settings:manage", "pages:draft"], 403],
    ["具 posts:write", ["posts:write"], 200],
  ])("%s", async (_role, permissions, status) => {
    signIn(...permissions);
    for (const response of [...await all(), await read()]) {
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
    expect(postDraftUseCases.publish).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  });

  it("跨站請求不可寫入", async () => {
    signIn("posts:write");
    expect((await all("https://evil.example")).map(({ status }) => status)).toEqual([403, 403, 403, 403]);
    expect(postDraftUseCases.save).not.toHaveBeenCalled();
    expect(postDraftUseCases.withdrawOne).not.toHaveBeenCalled();
  });

  it("儲存只回傳狀態不回傳內容；儲存與捨棄不清除公開快取、不留活動紀錄", async () => {
    signIn("posts:write");
    expect(await (await save()).json()).toEqual({ success: true, data: { revision: 3, editorName: "小編", updatedAt: updatedAt.toISOString() } });
    await discard();
    expect(postDraftUseCases.save).toHaveBeenCalledWith("p1", { content: { title: SECRET }, revision: 0 }, "u1");
    expect(postDraftUseCases.discard).toHaveBeenCalledWith("p1", { revision: 3 });
    expect(revalidatePublicContent).not.toHaveBeenCalled();
    expect(recordAuditEventSafely).not.toHaveBeenCalled();
  });

  it("讀取只回傳修訂號與最後編輯者，供取代他人版本使用；沒有變更時為 null", async () => {
    signIn("posts:write");
    expect(await (await read()).json()).toEqual({ success: true, data: { revision: 3, editorName: "小編", updatedAt: updatedAt.toISOString() } });
    vi.mocked(postDraftUseCases.get).mockResolvedValue(null);
    expect(await (await read()).json()).toEqual({ success: true, data: null });
  });

  it("發布後清除公開快取，活動紀錄只有欄位名稱，並回報發布時間與略過的項目", async () => {
    signIn("posts:write");
    expect((await (await send()).json()).data).toEqual({ publicRevision: 9, publishedAt: updatedAt.toISOString(), skippedCategories: ["舊分類"], skippedTags: [] });
    expect(revalidatePublicContent).toHaveBeenCalledExactlyOnceWith("post.changes_published");
    expect(vi.mocked(recordAuditEventSafely).mock.calls).toEqual([
      [{ action: "post.changes_published", resourceType: "post", resourceId: "p1", summary: { scope: "CASE", changedFields: ["slug", "metrics"] } }],
      [{ action: "post.slug_changed", resourceType: "post", resourceId: "p1", summary: { scope: "CASE" } }],
    ]);
  });

  it("改回草稿清除公開快取，活動紀錄以這篇為對象而不是批次", async () => {
    signIn("posts:write");
    expect((await withdraw()).status).toBe(200);
    expect(postDraftUseCases.withdrawOne).toHaveBeenCalledWith("p1", "u1");
    expect(revalidatePublicContent).toHaveBeenCalledExactlyOnceWith("post.unpublished");
    expect(vi.mocked(recordAuditEventSafely).mock.calls).toEqual([[{
      action: "post.unpublished", resourceType: "post", resourceId: "p1",
      summary: { scope: "ARTICLE", fromStatus: "PUBLISHED", toStatus: "DRAFT" },
    }]]);
  });

  it("這篇已由其他人改回草稿時視為完成，不清除快取也不留紀錄", async () => {
    signIn("posts:write");
    vi.mocked(postDraftUseCases.withdrawOne).mockResolvedValue(null);
    expect((await withdraw()).status).toBe(200);
    expect(revalidatePublicContent).not.toHaveBeenCalled();
    expect(recordAuditEventSafely).not.toHaveBeenCalled();
  });

  it("改回草稿被拒時回傳原因，不清除快取也不留紀錄", async () => {
    signIn("posts:write");
    vi.mocked(postDraftUseCases.withdrawOne).mockRejectedValue(new ApiException("代稱已被使用", 409));
    const response = await withdraw();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ message: "代稱已被使用" });
    expect(revalidatePublicContent).not.toHaveBeenCalled();
    expect(recordAuditEventSafely).not.toHaveBeenCalled();
  });

  it("公開內容已更新時以標頭回傳目前的公開版本號", async () => {
    signIn("posts:write");
    vi.mocked(postDraftUseCases.publish).mockRejectedValue(new PublicContentChanged(12));
    const response = await send();
    expect(response.status).toBe(428);
    expect(response.headers.get("x-public-revision")).toBe("12");
  });

  it.each([400, 404, 409, 412, 428])("發布被拒（%s）時不清除快取也不留紀錄", async (status) => {
    signIn("posts:write");
    vi.mocked(postDraftUseCases.publish).mockRejectedValue(new ApiException("拒絕", status));
    expect((await send()).status).toBe(status);
    expect(revalidatePublicContent).not.toHaveBeenCalled();
    expect(recordAuditEventSafely).not.toHaveBeenCalled();
  });
});
