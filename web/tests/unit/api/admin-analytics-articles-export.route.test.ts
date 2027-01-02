import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/admin/analytics/articles/export/route";
import { getSession } from "@/lib/auth";
import { postsQueries, trafficReportQueries } from "@/lib/server-queries";
import { DEFAULT_ADVICE_RULES } from "@/modules/traffic-reports/client";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({ postsQueries: { listPublishedForAnalysis: vi.fn() }, trafficReportQueries: { getSessions: vi.fn(), getSearchPages: vi.fn(), getAdviceRules: vi.fn() } }));
const period = { startDate: "2026-12-01", endDate: "2026-12-28", previousStartDate: "2026-11-03", previousEndDate: "2026-11-30" };
const article = { id: "p1", type: "ARTICLE" as const, slug: "sample", title: '測試「文章」,"標題"', formerSlugs: [], coverImage: null, caseCoverImage: null, seoDescription: null, publishedAt: new Date("2025-01-01"), updatedAt: new Date("2025-01-01"), categories: [] };
const request = (query = "", headers: HeadersInit = {}) => new Request(`http://localhost/api/admin/analytics/articles/export${query}`, { headers });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30") });
  vi.mocked(getSession).mockResolvedValue({ user: { email: "a@example.com", roleId: "role-1", permissions: ["admin:access", "analytics:view"] } } as never);
  vi.mocked(postsQueries.listPublishedForAnalysis).mockResolvedValue([article]);
  vi.mocked(trafficReportQueries.getSessions).mockResolvedValue({ status: "ok", rows: [], period, fetchedAt: new Date() });
  vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ status: "ok", rows: [], period, fetchedAt: new Date() });
  vi.mocked(trafficReportQueries.getAdviceRules).mockResolvedValue(DEFAULT_ADVICE_RULES);
});
afterAll(() => vi.useRealTimers());
describe("全部文章分析匯出", () => {
  it("拒絕未登入及缺少必要權限或角色的請求", async () => {
    vi.mocked(getSession).mockResolvedValueOnce(null);
    expect((await GET(request())).status).toBe(401);
    vi.mocked(getSession).mockResolvedValueOnce({ user: { email: "a@example.com", roleId: "role-1", permissions: ["admin:access"] } } as never);
    expect((await GET(request())).status).toBe(403);
    vi.mocked(getSession).mockResolvedValueOnce({ user: { email: "a@example.com", roleId: "role-1", permissions: ["analytics:view"] } } as never);
    expect((await GET(request())).status).toBe(403);
    vi.mocked(getSession).mockResolvedValueOnce({ user: { email: "a@example.com", permissions: ["admin:access", "analytics:view"] } } as never);
    expect((await GET(request())).status).toBe(403);
  });
  it("拒絕跨站請求並停用快取", async () => {
    const response = await GET(request("", { "sec-fetch-site": "cross-site" }));
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("輸出帶 BOM 的 CSV 並套用篩選", async () => {
    const response = await GET(request("?q=sample&type=ARTICLE&days=7"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const csv = new TextDecoder().decode(bytes);
    expect(csv).toContain('"標題","類型"');
    expect(csv).toContain('"測試「文章」,""標題""","文章","sample"');
    expect(new TextDecoder().decode(await (await GET(request("?q=不存在"))).arrayBuffer())).not.toContain("sample");
  });
  it("資料來源失敗時保留內容狀態而不輸出零成效", async () => {
    vi.mocked(trafficReportQueries.getSessions).mockResolvedValue({ status: "failed", code: "UNAVAILABLE" });
    vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ status: "failed", code: "UNAVAILABLE" });
    const csv = new TextDecoder().decode(await (await GET(request())).arrayBuffer());
    expect(csv).toContain("缺封面或搜尋描述");
    expect(csv).toContain("超過 180 天未更新");
    expect(csv).toContain('"無法讀取"');
    expect(csv).not.toContain('"0"');
  });
});
