import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/admin/subscribers/delivery/route";
import { requirePermission } from "@/lib/api-utils";
import { newsletterQueries } from "@/lib/server-queries";
import { newsletterRecovery } from "@/modules/newsletter";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
vi.mock("@/modules/newsletter", async () => ({ ...await import("@/modules/newsletter/application/recovery"), newsletterRecovery: { list: vi.fn(async () => []), operate: vi.fn(async () => ({ id: "job", status: "UNKNOWN" })) } }));
vi.mock("@/lib/api-utils", async (original) => ({ ...await original<typeof import("@/lib/api-utils")>(), requirePermission: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({ newsletterQueries: { listRecoveryItems: vi.fn(async () => []) } }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
/** 核對 API 只接受工作識別與固定操作。 */
function request(data: unknown, origin = "http://localhost") {
  return new Request("http://localhost/api/admin/subscribers/delivery", { method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(data) });
}
describe("Newsletter recovery API", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost"); vi.mocked(requirePermission).mockResolvedValue(null); });
  afterEach(() => vi.unstubAllEnvs());
  it("exposes only a view-protected private work list", async () => {
    expect((await GET(new Request("http://localhost/api/admin/subscribers/delivery"))).headers.get("Cache-Control")).toBe("private, no-store");
    expect(requirePermission).toHaveBeenCalledWith("subscribers:view");
    expect(newsletterQueries.listRecoveryItems).toHaveBeenCalledTimes(1);
    expect(newsletterRecovery.list).not.toHaveBeenCalled();
  });
  it.each([401, 403])("rejects missing send authorization (%s)", async (status) => {
    vi.mocked(requirePermission).mockResolvedValue(new Response(null, { status }) as never);
    expect((await POST(request({ id: "job", action: "retry" }))).status).toBe(status);
    expect(requirePermission).toHaveBeenCalledWith("subscribers:send");
    expect(newsletterRecovery.operate).not.toHaveBeenCalled();
  });
  it("rejects cross-site changes", async () => {
    expect((await POST(request({ id: "job", action: "retry" }, "https://attacker.test"))).status).toBe(403);
    expect(newsletterRecovery.operate).not.toHaveBeenCalled();
  });
  it("requires explicit provider-review acknowledgment before closing", async () => {
    expect((await POST(request({ id: "job", action: "close" }))).status).toBe(400);
    expect(newsletterRecovery.operate).not.toHaveBeenCalled();
  });
  it("audits the fixed action without arbitrary notes or PII", async () => {
    expect((await POST(request({ id: "job", action: "close", providerChecked: true }))).status).toBe(200);
    expect(recordAuditEventSafely).toHaveBeenCalledWith(expect.objectContaining({ action: "newsletter.delivery_closed", resourceId: "job", summary: { providerChecked: true } }));
  });
});
