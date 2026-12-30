import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "@/app/api/admin/analytics/advice-rules/route";
import { DEFAULT_ADVICE_RULES } from "@/modules/traffic-reports/client";

const state = vi.hoisted(() => ({ permissions: [] as string[], write: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getSession: async () => ({ user: { id: "u1", roleId: "r1", permissions: state.permissions } }) }));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: state.audit }));
vi.mock("@/modules/traffic-reports", async () => {
  const { createAdviceRules } = await import("@/modules/traffic-reports/application/advice-rules");
  return { adviceRules: createAdviceRules({ rules: { read: async () => null, write: state.write } }) };
});

const SITE = "http://localhost";
const put = (body: unknown) => PUT(new Request(`${SITE}/api/admin/analytics/advice-rules`, {
  method: "PUT", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify(body),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
  state.permissions = ["admin:access", "settings:manage"];
});

describe("PUT /api/admin/analytics/advice-rules", () => {
  it("儲存門檻並記錄稽核", async () => {
    const rules = { ...DEFAULT_ADVICE_RULES, minSessions: 50 };
    const response = await put(rules);
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual(rules);
    expect(state.write).toHaveBeenCalledWith(rules);
    expect(state.audit).toHaveBeenCalledWith(expect.objectContaining({ summary: { changedFields: ["trafficAdviceRules"] } }));
  });

  it("數值超出範圍時說明原因，不寫入也不記錄", async () => {
    const response = await put({ ...DEFAULT_ADVICE_RULES, aiShare: 0 });
    expect(response.status).toBe(400);
    expect((await response.json()).message).toBe("百分比請輸入 1 到 100 的整數");
    expect(state.write).not.toHaveBeenCalled();
    expect(state.audit).not.toHaveBeenCalled();
  });

  it("只有檢視權限時拒絕", async () => {
    state.permissions = ["admin:access", "analytics:view"];
    expect((await put(DEFAULT_ADVICE_RULES)).status).toBe(403);
    expect(state.write).not.toHaveBeenCalled();
  });
});
