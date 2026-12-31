import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "@/app/api/site-appearance/route";
import { POST } from "@/app/api/preview/layout/route";
import { requirePermission } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { startPreview } from "@/lib/server/draft-preview";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { siteAppearanceUseCases } from "@/modules/site-appearance";

vi.mock("@/lib/api-utils", async (original) => ({ ...await original<typeof import("@/lib/api-utils")>(), requirePermission: vi.fn() }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));
vi.mock("@/lib/server/draft-preview", () => ({ startPreview: vi.fn() }));
vi.mock("@/lib/server/revision-context", () => ({ revisionContext: vi.fn(async () => ({ actorId: "u1" })) }));
vi.mock("@/modules/site-appearance", () => ({
  siteAppearanceUseCases: { changeLayout: vi.fn(async () => ({ from: "CLASSIC", to: "EDITORIAL" })) },
}));

const ORIGIN = "http://localhost";

/** 送出版型切換。 */
function change(body: unknown, origin = ORIGIN) {
  return PUT(new Request(`${ORIGIN}/api/site-appearance`, { method: "PUT", headers: { origin }, body: JSON.stringify(body) }));
}

/** 送出預覽表單。 */
function preview(layout: string, origin = ORIGIN) {
  const body = new URLSearchParams({ layout });
  return POST(new Request(`${ORIGIN}/api/preview/layout`, { method: "POST", headers: { origin }, body }));
}

describe("站點外觀 API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", ORIGIN);
    vi.mocked(requirePermission).mockResolvedValue(null);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("切換版型後更新公開頁並留下稽核", async () => {
    const response = await change({ layout: "EDITORIAL" });
    expect(response.status).toBe(200);
    expect(siteAppearanceUseCases.changeLayout).toHaveBeenCalledWith({ layout: "EDITORIAL" }, { actorId: "u1" });
    expect(revalidatePublicContent).toHaveBeenCalledWith("appearance.layout_changed");
    expect(recordAuditEventSafely).toHaveBeenCalledWith({
      action: "appearance.layout_changed", resourceType: "site-appearance", resourceId: "default",
      summary: { fromLayout: "CLASSIC", toLayout: "EDITORIAL" },
    });
  });

  it.each([["切換", () => change({ layout: "EDITORIAL" })], ["預覽", () => preview("EDITORIAL")]])("%s需要設定管理權限", async (_name, send) => {
    vi.mocked(requirePermission).mockResolvedValue(new Response(null, { status: 403 }) as never);
    expect((await send()).status).toBe(403);
    expect(requirePermission).toHaveBeenCalledWith("settings:manage");
    expect(siteAppearanceUseCases.changeLayout).not.toHaveBeenCalled();
    expect(startPreview).not.toHaveBeenCalled();
  });

  it.each([["切換", () => change({ layout: "EDITORIAL" }, "https://attacker.test")], ["預覽", () => preview("EDITORIAL", "https://attacker.test")]])("拒絕從其他網站觸發%s", async (_name, send) => {
    expect((await send()).status).toBe(403);
    expect(siteAppearanceUseCases.changeLayout).not.toHaveBeenCalled();
    expect(startPreview).not.toHaveBeenCalled();
  });

  it("開始預覽後以 GET 前往首頁", async () => {
    const response = await preview("EDITORIAL");
    expect(startPreview).toHaveBeenCalledWith("layout", "EDITORIAL");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
  });

  it("拒絕預覽不存在的版型", async () => {
    expect((await preview("MAGAZINE")).status).toBe(400);
    expect(startPreview).not.toHaveBeenCalled();
  });
});
