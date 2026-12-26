import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PATCH } from "@/app/api/admin/subscribers/settings/route";
import { requirePermission } from "@/lib/api-utils";
import { siteSettingsQueries } from "@/lib/server-queries";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";

vi.mock("@/lib/server/revision-context", () => ({ revisionContext: async () => ({ actorId: "u1" }) }));
vi.mock("@/modules/site-settings", () => ({ siteSettingsUseCases: {
  getNewsletterSettings: vi.fn(async () => ({ showNewsletter: true, newsletterEmailEnabled: false })),
  updateNewsletterSettings: vi.fn(async (payload) => payload),
} }));
vi.mock("@/lib/api-utils", async (original) => ({
  ...await original<typeof import("@/lib/api-utils")>(), requirePermission: vi.fn(),
}));
vi.mock("@/lib/server-queries", () => ({ siteSettingsQueries: {
  getNewsletterSettings: vi.fn(async () => ({ showNewsletter: true, newsletterEmailEnabled: false })),
} }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn(async () => true) }));

/** 同源管理員設定 mutation。 */
function request(origin = "http://localhost") {
  return new Request("http://localhost/api/admin/subscribers/settings", {
    method: "PATCH", headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify({ newsletterEmailEnabled: true }),
  });
}

describe("Newsletter settings API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost");
    vi.mocked(requirePermission).mockResolvedValue(null);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("reads settings with view permission and no shared caching", async () => {
    const response = await GET(new Request("http://localhost/api/admin/subscribers/settings"));
    expect(requirePermission).toHaveBeenCalledWith("subscribers:view");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect((await response.json()).data).toEqual({ showNewsletter: true, newsletterEmailEnabled: false });
    expect(siteSettingsQueries.getNewsletterSettings).toHaveBeenCalledTimes(1);
    expect(siteSettingsUseCases.getNewsletterSettings).not.toHaveBeenCalled();
  });

  it.each([401, 403])("rejects unauthorized configuration (%s) without writes", async (status) => {
    vi.mocked(requirePermission).mockResolvedValue(new Response(null, { status }) as never);
    expect((await PATCH(request())).status).toBe(status);
    expect(requirePermission).toHaveBeenCalledWith("subscribers:configure");
    expect(siteSettingsUseCases.updateNewsletterSettings).not.toHaveBeenCalled();
  });

  it.each(["https://attacker.test", "null", ""])("rejects untrusted origin %s", async (origin) => {
    expect((await PATCH(request(origin))).status).toBe(403);
    expect(siteSettingsUseCases.updateNewsletterSettings).not.toHaveBeenCalled();
  });

  it("updates through application and audits only field names", async () => {
    expect((await PATCH(request())).status).toBe(200);
    expect(siteSettingsUseCases.updateNewsletterSettings).toHaveBeenCalledWith({ newsletterEmailEnabled: true }, { actorId: "u1" });
    expect(recordAuditEventSafely).toHaveBeenCalledWith(expect.objectContaining({
      action: "newsletter.settings_updated", summary: { changedFields: ["newsletterEmailEnabled"] },
    }));
  });
});
