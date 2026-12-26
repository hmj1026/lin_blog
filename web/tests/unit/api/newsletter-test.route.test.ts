import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/admin/subscribers/test/route";
import { requirePermission } from "@/lib/api-utils";
import { newsletterQueries } from "@/lib/server-queries";
import { newsletterAdministration } from "@/modules/newsletter";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";

vi.mock("@/modules/newsletter", async () => ({
  ...await import("@/modules/newsletter/application/administration"),
  newsletterAdministration: { getStatus: vi.fn(async () => ({ ready: false })), requestTest: vi.fn(async () => ({ id: "job", status: "QUEUED" })) },
}));
vi.mock("@/lib/api-utils", async (original) => ({ ...await original<typeof import("@/lib/api-utils")>(), requirePermission: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({ newsletterQueries: { getAdministrationStatus: vi.fn(async () => ({ ready: false })) } }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));

/** 管理者測試不接受指定收件人的 body。 */
function request(body: unknown = {}, origin = "http://localhost") {
  return new Request("http://localhost/api/admin/subscribers/test", { method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

describe("Newsletter administrator test API", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost"); vi.mocked(requirePermission).mockResolvedValue(null); });
  afterEach(() => vi.unstubAllEnvs());
  it("allows viewing readiness without granting send permission", async () => {
    expect((await GET(new Request("http://localhost/api/admin/subscribers/test"))).status).toBe(200);
    expect(requirePermission).toHaveBeenCalledWith("subscribers:view");
    expect(newsletterQueries.getAdministrationStatus).toHaveBeenCalledTimes(1);
    expect(newsletterAdministration.getStatus).not.toHaveBeenCalled();
  });
  it.each([401, 403])("rejects callers without send authorization (%s)", async (status) => {
    vi.mocked(requirePermission).mockResolvedValue(new Response(null, { status }) as never);
    expect((await POST(request())).status).toBe(status);
    expect(requirePermission).toHaveBeenCalledWith("subscribers:send");
    expect(newsletterAdministration.requestTest).not.toHaveBeenCalled();
  });
  it("rejects cross-site writes", async () => {
    expect((await POST(request({}, "https://attacker.test"))).status).toBe(403);
    expect(newsletterAdministration.requestTest).not.toHaveBeenCalled();
  });
  it("rejects arbitrary recipient fields", async () => {
    expect((await POST(request({ to: "untrusted@example.test" }))).status).toBe(400);
    expect(newsletterAdministration.requestTest).not.toHaveBeenCalled();
  });
  it("returns pending and audits only the job identifier", async () => {
    const response = await POST(request());
    expect(response.status).toBe(202);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(recordAuditEventSafely).toHaveBeenCalledWith({ action: "newsletter.test_requested", resourceType: "newsletter-delivery", resourceId: "job", summary: { status: "QUEUED" } });
  });
});
