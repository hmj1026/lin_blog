import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, PUT } from "@/app/api/page-drafts/[page]/route";
import { POST as publish } from "@/app/api/page-drafts/[page]/publish/route";
import { getSession } from "@/lib/auth";
import { ApiException, PublicContentChanged } from "@/lib/errors";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { pageDraftUseCases, type DraftPage } from "@/modules/page-drafts";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn(), changedFieldNames: () => [] }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({
  siteAppearanceQueries: { getHomepage: async () => DEFAULT_HOMEPAGE },
  siteSettingsQueries: { getDefault: async () => null },
}));

const origin = "http://localhost";
const SECRET = "草稿機密文字";

const signIn = (...permissions: string[]) => vi.mocked(getSession).mockResolvedValue(
  permissions.length ? { user: { id: "u1", roleId: "r1", permissions: ["admin:access", ...permissions] } } as never : null,
);
const params = (page = "homepage") => ({ params: Promise.resolve({ page }) });
const request = (method: string, body?: unknown, source = origin) => new Request(`${origin}/api/page-drafts/homepage`, {
  method, headers: { origin: source }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

/** 依序呼叫四個操作。 */
const calls = (source = origin, page?: DraftPage) => [
  () => GET(request("GET"), params(page)),
  () => PUT(request("PUT", { content: DEFAULT_HOMEPAGE, revision: 0 }, source), params(page)),
  () => DELETE(request("DELETE", { revision: 1 }, source), params(page)),
  () => publish(request("POST", { revision: 1 }, source), params(page)),
];

async function statuses(source?: string, page?: DraftPage) {
  const responses = [];
  for (const call of calls(source, page)) responses.push(await call());
  return responses;
}

describe("頁面草稿 API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", origin);
    const record = { content: { secret: SECRET }, revision: 1, baseRevision: 0, restored: false, editorName: "小編", updatedAt: new Date() };
    vi.spyOn(pageDraftUseCases, "get").mockResolvedValue(record);
    vi.spyOn(pageDraftUseCases, "save").mockResolvedValue(record);
    vi.spyOn(pageDraftUseCases, "discard").mockResolvedValue(undefined);
    vi.spyOn(pageDraftUseCases, "publish").mockResolvedValue({ changedFields: ["sections"], publicRevision: 1 });
  });
  afterEach(() => vi.unstubAllEnvs());

  describe.each(["homepage", "about", "collaboration"] as const)("%s 的權限", (page) => it.each([
    ["未登入", [], [401, 401, 401, 401]],
    ["沒有權限", ["posts:write"], [403, 403, 403, 403]],
    ["只有草稿權限", ["pages:draft"], [200, 200, 200, 403]],
    ["管理者", ["settings:manage"], [200, 200, 200, 200]],
  ])("%s", async (_role, permissions, expected) => {
    signIn(...permissions);
    const responses = await statuses(undefined, page);
    expect(responses.map(({ status }) => status)).toEqual(expected);
    for (const response of responses) {
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      if (response.status !== 200) expect(await response.text()).not.toContain(SECRET);
    }
  }));

  it("只有草稿權限的人嘗試發布時，不觸發發布與快取清除", async () => {
    signIn("pages:draft");
    await publish(request("POST", { revision: 1 }), params());
    expect(pageDraftUseCases.publish).not.toHaveBeenCalled();
    expect(revalidatePublicContent).not.toHaveBeenCalled();
  });

  it("跨站請求不可寫入", async () => {
    signIn("settings:manage");
    expect((await statuses("https://evil.example")).map(({ status }) => status)).toEqual([200, 403, 403, 403]);
    expect(pageDraftUseCases.save).not.toHaveBeenCalled();
  });

  it("不支援的頁面回 404", async () => {
    signIn("settings:manage");
    expect((await GET(request("GET"), params("contact"))).status).toBe(404);
    expect((await publish(request("POST", { revision: 1 }), params("constructor"))).status).toBe(404);
  });

  it("儲存與捨棄不清除公開快取，也不回傳內容", async () => {
    signIn("pages:draft");
    const saved = await PUT(request("PUT", { content: DEFAULT_HOMEPAGE, revision: 0 }), params());
    expect(await saved.text()).not.toContain(SECRET);
    await DELETE(request("DELETE", { revision: 1 }), params());
    expect(revalidatePublicContent).not.toHaveBeenCalled();
    expect(pageDraftUseCases.save).toHaveBeenCalledWith("homepage", { content: DEFAULT_HOMEPAGE, revision: 0 }, "u1");
  });

  it("只改版型時只記一筆版型變更", async () => {
    signIn("settings:manage");
    vi.mocked(pageDraftUseCases.publish).mockResolvedValue({
      changedFields: ["layout"], publicRevision: 2, layoutChange: { from: "CLASSIC", to: "EDITORIAL" },
    });
    await publish(request("POST", { revision: 1 }), params());
    expect(recordAuditEventSafely).toHaveBeenCalledExactlyOnceWith({
      action: "appearance.layout_changed", resourceType: "site-appearance", resourceId: "default",
      summary: { fromLayout: "CLASSIC", toLayout: "EDITORIAL" },
    });
  });

  it("版型以外還有變更時，首頁發布紀錄不重複列版型，並帶圖片位置", async () => {
    signIn("settings:manage");
    vi.mocked(pageDraftUseCases.publish).mockResolvedValue({
      changedFields: ["layout", "placements"], placementKeys: ["life"], publicRevision: 2,
      layoutChange: { from: "CLASSIC", to: "EDITORIAL" },
    });
    await publish(request("POST", { revision: 1 }), params());
    expect(recordAuditEventSafely).toHaveBeenCalledTimes(2);
    expect(recordAuditEventSafely).toHaveBeenCalledWith(expect.objectContaining({
      action: "appearance.homepage_updated", summary: { changedFields: ["placements"], placementKeys: ["life"] },
    }));
  });

  it.each([
    ["homepage", "appearance.homepage_updated", "site-appearance", "default", "sections"],
    ["about", "settings.about_updated", "site-settings", "default", "aboutTitle"],
    ["collaboration", "page.collaboration_updated", "site-page", "collaboration", "published"],
  ])("發布 %s 清除公開快取並留下稽核紀錄", async (page, action, resourceType, resourceId, field) => {
    signIn("settings:manage");
    const changedFields = [field];
    vi.mocked(pageDraftUseCases.publish).mockResolvedValue({ changedFields, publicRevision: 2 });
    const response = await publish(request("POST", { revision: 1 }), params(page));
    expect(await response.json()).toEqual({ success: true, data: { publicRevision: 2 } });
    expect(revalidatePublicContent).toHaveBeenCalledWith(action);
    expect(recordAuditEventSafely).toHaveBeenCalledWith({ action, resourceType, resourceId, summary: { changedFields } });
  });

  it("需要確認時以標頭回傳目前的公開版本號", async () => {
    signIn("settings:manage");
    vi.mocked(pageDraftUseCases.publish).mockRejectedValue(new PublicContentChanged(12));
    const response = await publish(request("POST", { revision: 1 }), params());
    expect(response.status).toBe(428);
    expect(response.headers.get("x-public-revision")).toBe("12");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(revalidatePublicContent).not.toHaveBeenCalled();
  });

  it.each([412, 428])("發布被拒（%s）時不清除快取", async (status) => {
    signIn("settings:manage");
    vi.mocked(pageDraftUseCases.publish).mockRejectedValue(new ApiException("拒絕", status));
    expect((await publish(request("POST", { revision: 1 }), params())).status).toBe(status);
    expect(revalidatePublicContent).not.toHaveBeenCalled();
    expect(recordAuditEventSafely).not.toHaveBeenCalled();
  });
});
