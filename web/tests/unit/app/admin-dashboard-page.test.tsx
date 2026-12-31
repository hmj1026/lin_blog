import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminDashboardPage from "@/app/(admin)/admin/page";
import { getSession } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { auditQueries, inquiryQueries, postsQueries } from "@/lib/server-queries";

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({
  postsQueries: { listAdminPosts: vi.fn() },
  auditQueries: { countAuditEvents: vi.fn(async () => 4) },
  inquiryQueries: { unreadSummary: vi.fn(async () => ({ total: 3, latest: [] })) },
}));
// 首頁提醒與流量區塊另有各自的測試
vi.mock("@/lib/server/storefront", () => ({ getHomepageHealth: vi.fn(async () => null) }));
vi.mock("@/components/admin/traffic/dashboard-traffic", () => ({ DashboardTraffic: () => <div>流量區塊</div> }));

async function show(...permissions: string[]) {
  vi.mocked(getSession).mockResolvedValue({ user: { permissions } } as never);
  render(await AdminDashboardPage());
}

describe("AdminDashboardPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(postsQueries.listAdminPosts).mockImplementation(async ({ type, status, pending }) => ({
      data: [], pagination: { page: 1, pageSize: 1, total: pending ? (type === "CASE" ? 1 : 3) : type === "CASE" && status === "DRAFT" ? 2 : type === "ARTICLE" ? 5 : 0, totalPages: 1 },
    }));
  });

  it("文章與案例分別計數，連到各自已篩選的列表", async () => {
    await show("admin:access", "posts:write");
    expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["5 篇草稿", "/admin/posts?status=DRAFT"],
      ["5 篇排程", "/admin/posts?status=SCHEDULED"],
      ["3 篇有未發布的變更", "/admin/posts?pending=true"],
      ["2 件案例草稿", "/admin/cases?status=DRAFT"],
      ["1 件案例有未發布的變更", "/admin/cases?pending=true"],
    ]);
    for (const [filters] of vi.mocked(postsQueries.listAdminPosts).mock.calls) expect(filters).toMatchObject({ deleted: false, pageSize: 1 });
  });

  it("僅有 admin:access 時不查詢也不顯示任何領域的資料", async () => {
    await show("admin:access");
    expect(postsQueries.listAdminPosts).not.toHaveBeenCalled();
    expect(inquiryQueries.unreadSummary).not.toHaveBeenCalled();
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(screen.queryByText("流量區塊")).not.toBeInTheDocument();
  });

  it("只有分析權限時顯示流量，不以 0 假冒草稿數", async () => {
    await show("admin:access", "analytics:view");
    expect(screen.getByText("流量區塊")).toBeInTheDocument();
    expect(postsQueries.listAdminPosts).not.toHaveBeenCalled();
    expect(screen.queryByText(/草稿/)).not.toBeInTheDocument();
  });

  it.each([
    [["admin:access", "inquiries:manage"], true],
    [["admin:access", "posts:write", "settings:manage", "exports:download"], false],
    [["inquiries:manage"], false],
  ])("權限 %j 是否查詢並顯示未讀聯絡：%s", async (permissions, expected) => {
    await show(...permissions);
    expect(inquiryQueries.unreadSummary).toHaveBeenCalledTimes(expected ? 1 : 0);
    expect(screen.queryAllByRole("region", { name: "合作聯絡" })).toHaveLength(expected ? 1 : 0);
  });

  it("具 audit:view 時顯示近 7 個台北日的高風險筆數，連結帶相同期間與等級", async () => {
    // 台北時間已是 12 月 31 日
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T17:00:00.000Z") });
    try {
      await show("admin:access", "audit:view");
    } finally {
      vi.useRealTimers();
    }
    expect(auditQueries.countAuditEvents).toHaveBeenCalledExactlyOnceWith({
      since: new Date("2026-12-25T00:00:00.000+08:00"), until: new Date("2026-12-31T23:59:59.999+08:00"), level: "high",
    });
    expect(screen.getByRole("link", { name: "4 筆高風險操作" })).toHaveAttribute("href", "/admin/audit?from=2026-12-25&to=2026-12-31&level=high");
  });

  it.each([[["admin:access", "users:manage"]], [["audit:view"]]])("權限 %j 不查詢也不顯示高風險筆數", async (permissions) => {
    await show(...permissions);
    expect(auditQueries.countAuditEvents).not.toHaveBeenCalled();
    expect(screen.queryByText(/高風險/)).not.toBeInTheDocument();
  });

  it("高風險筆數讀取失敗時記錄錯誤，只有該項顯示讀取失敗", async () => {
    vi.mocked(auditQueries.countAuditEvents).mockRejectedValueOnce(new Error("db down"));
    await show("admin:access", "audit:view", "posts:write");
    const item = screen.getByRole("region", { name: "高風險操作" });
    expect(within(item).getByRole("alert")).toHaveTextContent("暫時無法讀取");
    expect(within(item).queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "待發布內容" })).toBeVisible();
    expect(logger.error).toHaveBeenCalledExactlyOnceWith("admin.dashboard.high_risk_failed", { code: "QUERY_FAILED" });
  });
});
