import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/admin/subscribers/backfill/batches/route";
import { requirePermission } from "@/lib/api-utils";
import { newsletterQueries } from "@/lib/server-queries";
import { newsletterBackfillBatch } from "@/modules/newsletter";
vi.mock("@/modules/newsletter", async () => ({ ...await import("@/modules/newsletter/application/backfill-batch"), ...await import("@/modules/newsletter/application/administration"), newsletterBackfillBatch: { start: vi.fn(async () => ({ id: "batch" })), control: vi.fn(async () => ({ id: "batch" })), list: vi.fn(async () => []), get: vi.fn() } }));
vi.mock("@/lib/api-utils", async original => ({ ...await original<typeof import("@/lib/api-utils")>(), requirePermission: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({ newsletterQueries: { listBackfillBatches: vi.fn(async () => []), getBackfillBatch: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ getSession: vi.fn(async () => ({ user: { id: "server-admin" } })) }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
/** 管理者 POST 採同源與 strict payload。 */
function request(data: unknown, origin = "http://localhost") {
  return new Request("http://localhost/api/admin/subscribers/backfill/batches", { method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(data) });
}
describe("Newsletter batch API", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost"); vi.mocked(requirePermission).mockResolvedValue(null); });
  afterEach(() => vi.unstubAllEnvs());
  it.each([401, 403])("requires send permission for every mutation (%s)", async status => {
    vi.mocked(requirePermission).mockResolvedValue(new Response(null, { status }) as never);
    expect((await POST(request({ action: "start", previewId: "preview" }))).status).toBe(status);
    expect(requirePermission).toHaveBeenCalledWith("subscribers:send");
    expect(newsletterBackfillBatch.start).not.toHaveBeenCalled();
  });
  it("rejects a client actor or recipient list", async () => {
    expect((await POST(request({ action: "start", previewId: "preview", actorId: "forged" }))).status).toBe(400);
    expect(newsletterBackfillBatch.start).not.toHaveBeenCalled();
  });
  it("rejects cross-origin writes", async () => {
    expect((await POST(request({ action: "pause", id: "batch" }, "https://attacker.test"))).status).toBe(403);
  });
  it("uses the authenticated actor and a server preview", async () => {
    const response = await POST(request({ action: "start", previewId: "preview" }));
    expect(response.status).toBe(200);
    expect(newsletterBackfillBatch.start).toHaveBeenCalledWith({ previewId: "preview", actorId: "server-admin" });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });
  it("reads aggregate progress with view permission", async () => {
    expect((await GET(new Request("http://localhost/api/admin/subscribers/backfill/batches"))).status).toBe(200);
    expect(requirePermission).toHaveBeenCalledWith("subscribers:view");
    expect(newsletterQueries.listBackfillBatches).toHaveBeenCalledTimes(1);
    expect(newsletterBackfillBatch.list).not.toHaveBeenCalled();
  });
});
