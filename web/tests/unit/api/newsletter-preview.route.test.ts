import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/admin/subscribers/backfill/preview/route";
import { requirePermission } from "@/lib/api-utils";
import { newsletterQueries } from "@/lib/server-queries";
import { newsletterBackfillPreview } from "@/modules/newsletter";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
vi.mock("@/modules/newsletter", async () => ({ ...await import("@/modules/newsletter/application/backfill-preview"), newsletterBackfillPreview: { create: vi.fn(async () => ({ id: "preview", counts: { ELIGIBLE: 5 } })), get: vi.fn(async () => ({ id: "preview" })) } }));
vi.mock("@/lib/api-utils", async (original) => ({ ...await original<typeof import("@/lib/api-utils")>(), requirePermission: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({ newsletterQueries: { getBackfillPreview: vi.fn(async () => ({ id: "preview" })) } }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
/** 預覽範圍不能由 request 指定。 */
function request(data: unknown = {}, origin = "http://localhost") {
  return new Request("http://localhost/api/admin/subscribers/backfill/preview", { method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(data) });
}
describe("Newsletter preview API", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost"); vi.mocked(requirePermission).mockResolvedValue(null); });
  afterEach(() => vi.unstubAllEnvs());
  it.each([401, 403])("requires send permission even for preview creation (%s)", async (status) => {
    vi.mocked(requirePermission).mockResolvedValue(new Response(null, { status }) as never);
    expect((await POST(request())).status).toBe(status);
    expect(requirePermission).toHaveBeenCalledWith("subscribers:send");
    expect(newsletterBackfillPreview.create).not.toHaveBeenCalled();
  });
  it("rejects cross-site preview writes", async () => {
    expect((await POST(request({}, "https://attacker.test"))).status).toBe(403);
    expect(newsletterBackfillPreview.create).not.toHaveBeenCalled();
  });
  it("rejects client recipient lists and cutoffs", async () => {
    expect((await POST(request({ emails: ["private@example.test"], cutoff: "2099-01-01" }))).status).toBe(400);
    expect(newsletterBackfillPreview.create).not.toHaveBeenCalled();
  });
  it("creates an audited private server preview", async () => {
    const response = await POST(request());
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(recordAuditEventSafely).toHaveBeenCalledWith(expect.objectContaining({ action: "newsletter.backfill_preview_created", resourceId: "preview", summary: { eligible: 5 } }));
  });
  it("reads an existing preview with view permission", async () => {
    expect((await GET(new Request("http://localhost/api/admin/subscribers/backfill/preview?id=preview"))).status).toBe(200);
    expect(requirePermission).toHaveBeenCalledWith("subscribers:view");
    expect(newsletterQueries.getBackfillPreview).toHaveBeenCalledWith("preview");
    expect(newsletterBackfillPreview.get).not.toHaveBeenCalled();
  });
});
