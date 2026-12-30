import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PUT } from "@/app/api/site-appearance/homepage/route";
import { requirePermission } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { DEFAULT_HOMEPAGE, homepageSchema } from "@/modules/site-appearance/domain/homepage";
import { sanitizeAuditSummary } from "@/modules/audit/domain/audit-summary";

vi.mock("@/lib/server/revision-context", () => ({ revisionContext: async () => ({ actorId: "u1" }) }));
vi.mock("@/lib/api-utils", async original => ({ ...await original<typeof import("@/lib/api-utils")>(), requirePermission: vi.fn() }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({
  siteAppearanceQueries: { getHomepage: async () => DEFAULT_HOMEPAGE }, siteSettingsQueries: { getDefault: async () => ({ showAbout: true }) },
}));
vi.mock("@/modules/site-appearance", () => ({ siteAppearanceUseCases: { updateHomepage: async (value: unknown) => homepageSchema.parse(value) } }));

const origin = "http://localhost";
/** 模擬不同來源的首頁儲存請求。 */
function save(data: unknown, source = origin) {
  return PUT(new Request(origin + "/api/site-appearance/homepage", { method: "PUT", headers: { origin: source }, body: JSON.stringify(data) }));
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", origin);
  vi.mocked(requirePermission).mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());

it("拒絕跨站、無權限與格式錯誤的儲存", async () => {
  expect((await save(DEFAULT_HOMEPAGE, "https://other.test")).status).toBe(403);
  vi.mocked(requirePermission).mockResolvedValueOnce(new Response(null, { status: 403 }) as never);
  expect((await save(DEFAULT_HOMEPAGE)).status).toBe(403);
  expect(requirePermission).toHaveBeenCalledWith("settings:manage");
  expect((await save({})).status).toBe(400);
  expect(recordAuditEventSafely).not.toHaveBeenCalled();
});

it.each(["sections", "navItems"] as const)("稽核只記變動的 %s", async key => {
  const data = structuredClone(DEFAULT_HOMEPAGE);
  data[key].reverse();
  expect((await save(data)).status).toBe(200);
  const action = "appearance.homepage_updated";
  const summary = { changedFields: [key] };
  expect(revalidatePublicContent).toHaveBeenCalledWith(action);
  expect(recordAuditEventSafely).toHaveBeenCalledWith({ action, resourceType: "site-appearance", resourceId: "default", summary });
  expect(sanitizeAuditSummary(summary, action)).toEqual(summary);
});

it("稽核記錄變動的頁面開關，與公開值相同的不記", async () => {
  expect((await save({ ...DEFAULT_HOMEPAGE, showAbout: false, showCases: true })).status).toBe(200);
  expect(recordAuditEventSafely).toHaveBeenCalledWith(expect.objectContaining({ summary: { changedFields: ["showAbout"] } }));
});

it("首頁稽核只允許首頁欄位", () => {
  expect(sanitizeAuditSummary({ changedFields: ["name", "navItems", "sections", "showAbout"] }, "appearance.homepage_updated"))
    .toEqual({ changedFields: ["navItems", "sections", "showAbout"] });
});
