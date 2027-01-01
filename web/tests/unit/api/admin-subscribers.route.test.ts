import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "@/app/api/admin/subscribers/route";
import { newsletterQueries } from "@/lib/server-queries";
import { requirePermission } from "@/lib/api-utils";
import { logger } from "@/lib/logger";

vi.mock("@/lib/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/server-queries", () => ({
  newsletterQueries: {
    listSubscriptions: vi.fn(),
    countSubscriptionsByStatus: vi.fn(),
    countSubscriberGrowth: vi.fn(),
  },
}));

vi.mock("@/lib/api-utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-utils")>();
  return {
    ...actual,
    requirePermission: vi.fn(),
  };
});

function makeRequest(query = "") {
  return new Request(`http://localhost/api/admin/subscribers${query}`) as any;
}

describe("GET /api/admin/subscribers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (newsletterQueries.countSubscriptionsByStatus as any).mockResolvedValue({ PENDING: 1, CONFIRMED: 2, UNSUBSCRIBED: 3 });
    (newsletterQueries.countSubscriberGrowth as any).mockResolvedValue({ last7Days: 1, last30Days: 2 });
  });

  it.each([
    [401, "未授權", "未登入請求"],
    [403, "禁止存取", "缺乏權限的編輯帳號"],
  ])("回傳 %i（%s），不含 data/total、加上 no-store，並檢查 subscribers:view 權限", async (status, message) => {
    (requirePermission as any).mockResolvedValue(
      Response.json({ success: false, message }, { status })
    );

    const res = await GET(makeRequest());
    const json = await res.json();

    expect(requirePermission).toHaveBeenCalledWith("subscribers:view");
    expect(res.status).toBe(status);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(json).not.toHaveProperty("data");
    expect(json.data).toBeUndefined();
    expect(JSON.stringify(json)).not.toMatch(/total/i);
    expect(newsletterQueries.listSubscriptions).not.toHaveBeenCalled();
  });

  it("returns bounded, safe-DTO items with total/page/pageSize on success", async () => {
    (requirePermission as any).mockResolvedValue(null);
    const createdAt = new Date("2026-01-01T00:00:00Z");
    // use case 現在回傳實際生效（已夾限）的 page / pageSize，route 依此誠實回傳
    (newsletterQueries.listSubscriptions as any).mockResolvedValue({
      items: [{
        id: "s1",
        name: "Reader",
        email: "reader@example.com",
        status: "CONFIRMED",
        consentNoticeVersion: "2026-09-05-v1",
        createdAt,
        requestedAt: createdAt,
        confirmedAt: createdAt,
        lastUnsubscribedAt: null,
      }],
      total: 1,
      page: 1,
      pageSize: 10,
      status: "CONFIRMED",
    });

    const res = await GET(makeRequest("?page=1&pageSize=10"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(json.data.items[0]).toMatchObject({
      id: "s1",
      status: "CONFIRMED",
      consentNoticeVersion: "2026-09-05-v1",
    });
    expect(json.data.counts).toEqual({ PENDING: 1, CONFIRMED: 2, UNSUBSCRIBED: 3 });
    expect(json.data.growth).toEqual({ last7Days: 1, last30Days: 2 });
    expect(json.data.total).toBe(1);
    expect(json.data.page).toBe(1);
    expect(json.data.pageSize).toBe(10);
  });

  it("echoes the use case's effective (clamped) pageSize, not the oversized requested value", async () => {
    (requirePermission as any).mockResolvedValue(null);
    // 請求 pageSize=9999，use case 夾限為 50 並回傳生效值
    (newsletterQueries.listSubscriptions as any).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 });

    const res = await GET(makeRequest("?page=1&pageSize=9999"));
    const json = await res.json();

    expect(json.data.pageSize).toBe(50);
  });

  it("passes a lifecycle status query and defaults invalid values to CONFIRMED in the use case", async () => {
    (requirePermission as any).mockResolvedValue(null);
    (newsletterQueries.listSubscriptions as any).mockResolvedValue({
      items: [], total: 0, page: 1, pageSize: 20, status: "PENDING",
    });

    await GET(makeRequest("?status=PENDING"));

    expect(newsletterQueries.listSubscriptions).toHaveBeenCalledWith(expect.objectContaining({ status: "PENDING" }));
  });

  it.each([
    ["去除搜尋詞前後空白", "?q=%20%20reader%40example.com%20%20", { search: "reader@example.com" }],
    ["空白搜尋詞省略為 undefined", "?q=%20%20", { search: undefined }],
    ["過長搜尋詞截斷為 200 字元", `?q=${"a".repeat(500)}`, { search: "a".repeat(200) }],
    ["無效分頁參數退回預設值", "?page=not-a-number&pageSize=-5", { page: 1, pageSize: 20 }],
    ["帶有多餘字元的分頁參數退回預設值", "?page=2junk&pageSize=30abc", { page: 1, pageSize: 20 }],
  ])("正規化查詢參數：%s", async (_name, query, expected) => {
    (requirePermission as any).mockResolvedValue(null);
    (newsletterQueries.listSubscriptions as any).mockResolvedValue({ items: [], total: 0 });

    await GET(makeRequest(query));

    expect(newsletterQueries.listSubscriptions).toHaveBeenCalledWith(expect.objectContaining(expected));
  });

  it("use case 拋出錯誤時回傳泛化 500、加上 no-store 並遮蔽日誌敏感資訊", async () => {
    // PII 相鄰 route：DB 錯誤字串可能含連線資訊或個資，日誌只保留泛化錯誤碼
    (requirePermission as any).mockResolvedValue(null);
    const dbError = new Error("connection to db://user:secret@host failed for ada@example.com");
    (newsletterQueries.listSubscriptions as any).mockRejectedValue(dbError);

    const res = await GET(makeRequest());
    const json = await res.json();

    expect(res.status).toBe(500);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(json.success).toBe(false);
    expect(json.message).not.toMatch(/db connection string|secret@host|ada@example\.com/);
    const logged = JSON.stringify((logger.error as any).mock.calls);
    expect(logged).not.toContain("secret@host");
    expect(logged).not.toContain("ada@example.com");
    expect(logged).not.toContain("stack");
  });
});
