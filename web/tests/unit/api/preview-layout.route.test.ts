import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/preview/layout/route";
import { requirePermission } from "@/lib/api-utils";
import { startPreview } from "@/lib/server/draft-preview";

vi.mock("@/lib/api-utils", async (original) => ({ ...await original<typeof import("@/lib/api-utils")>(), requirePermission: vi.fn() }));
vi.mock("@/lib/server/draft-preview", () => ({ startPreview: vi.fn() }));

const ORIGIN = "http://localhost";

/** 送出預覽表單。 */
function preview(layout: string, origin = ORIGIN) {
  const body = new URLSearchParams({ layout });
  return POST(new Request(`${ORIGIN}/api/preview/layout`, { method: "POST", headers: { origin }, body }));
}

describe("版型整站預覽 API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", ORIGIN);
    vi.mocked(requirePermission).mockResolvedValue(null);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("預覽需要設定管理權限", async () => {
    vi.mocked(requirePermission).mockResolvedValue(new Response(null, { status: 403 }) as never);
    expect((await preview("EDITORIAL")).status).toBe(403);
    expect(requirePermission).toHaveBeenCalledWith("settings:manage");
    expect(startPreview).not.toHaveBeenCalled();
  });

  it("拒絕從其他網站觸發預覽", async () => {
    expect((await preview("EDITORIAL", "https://attacker.test")).status).toBe(403);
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
