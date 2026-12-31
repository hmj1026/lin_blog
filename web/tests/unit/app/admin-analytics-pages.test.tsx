import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import AdminTrafficPage from "@/app/(admin)/admin/analytics/page";
import { SiteViewStats } from "@/components/admin/traffic/site-view-stats";
import AdminPostEventBrowserPage from "@/app/(admin)/admin/analytics/posts/[postId]/page";
import { analyticsQueries, trafficReportQueries } from "@/lib/server-queries";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { postsQueries } from "@/lib/server-queries";

// Mock dependencies
// 模組組合根會連線資料庫；純函式使用實際的領域程式
vi.mock("@/modules/analytics", () => vi.importActual("@/modules/analytics/domain"));

vi.mock("@/lib/server-queries", () => ({
  analyticsQueries: {
    listPostAnalyticsSummary: vi.fn(),
    getPostSummary: vi.fn(),
    listPostViewEvents: vi.fn(),
    summarizePostViewEvents: vi.fn(),
  },
  trafficReportQueries: { getSessions: vi.fn() },
  postsQueries: { listAllCategories: vi.fn(), listAllTags: vi.fn() },
}));

vi.mock("@/components/admin/traffic/traffic-overview", () => ({ ChannelFilter: () => null, SearchConsoleNotice: () => null, TrafficOverview: () => null }));

vi.mock("@/lib/auth", () => ({
  getSession: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => { throw new Error("Redirected"); }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: any) => <a href={href}>{children}</a>,
}));

// Mock data
const mockSession = {
  user: {
    roleId: "admin",
    email: "admin@example.com",
    permissions: ["analytics:view", "analytics:view_sensitive"],
  },
};
const mockSessionNoPermission = {
  user: { roleId: "admin", email: "admin@example.com", permissions: [] },
};
const mockAnalyticsList = [
  {
    postId: "1",
    title: "Test Post",
    slug: "test-post",
    views: 100,
    uniqueCount: 80,
    previousViews: 50,
    previousUniqueCount: 40,
    percentChange: 100,
    sources: [{ source: "google", name: "Google", count: 70 }],
    lastViewedAt: new Date("2025-01-01T12:00:00Z"),
  },
];
const mockPostSummary = {
  id: "1",
  title: "Test Post",
  slug: "test-post",
  deletedAt: null,
};
const mockEvents = {
  total: 150,
  page: 1,
  pageSize: 50,
  totalPages: 3,
  events: [
    {
      id: "ev1",
      viewedAt: new Date("2025-01-01T10:00:00Z"),
      deviceType: "DESKTOP",
      ip: "127.0.0.1",
      userAgent: "Mozilla Chrome",
      referer: null,
      source: null,
    },
  ],
};

const siteStats = async (params: Record<string, string> = {}, canAudit = true) => render(await SiteViewStats({ params, canAudit }));

describe("流量分析頁", () => {
  beforeEach(() => vi.clearAllMocks());

  it("沒有 analytics:view 時拒絕存取且不查詢", async () => {
    (getSession as any).mockResolvedValue(mockSessionNoPermission);
    render(await AdminTrafficPage({ searchParams: Promise.resolve({}) }));

    expect(screen.getByRole("heading", { name: "無法存取此頁面" })).toBeInTheDocument();
    expect(analyticsQueries.listPostAnalyticsSummary).not.toHaveBeenCalled();
    expect(trafficReportQueries.getSessions).not.toHaveBeenCalled();
  });

  it("未登入時導向登入頁", async () => {
    (getSession as any).mockResolvedValue(null);
    await expect(AdminTrafficPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("Redirected");
    expect(redirect).toHaveBeenCalledWith("/login");
  });
});

describe("本站瀏覽紀錄（非 GA4）", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (trafficReportQueries.getSessions as any).mockResolvedValue({ status: "unconfigured", missing: ["GA4_PROPERTY_ID"] });
    (analyticsQueries.listPostAnalyticsSummary as any).mockResolvedValue(mockAnalyticsList);
    (postsQueries.listAllCategories as any).mockResolvedValue([{ id: "cat-1", name: "設計", deletedAt: null }]);
    (postsQueries.listAllTags as any).mockResolvedValue([{ id: "tag-1", name: "Next.js", deletedAt: null }]);
  });

  it("套用分類、標籤與發布期間，並顯示每日平均、來源占比與成長摘要", async () => {
    await siteStats({ days: "7", category: "cat-1", tag: "tag-1", publishedFrom: "2025-01-01", publishedTo: "2025-12-31" });

    expect(analyticsQueries.listPostAnalyticsSummary).toHaveBeenCalledWith({ days: 7, categoryId: "cat-1", tagId: "tag-1", publishedFrom: expect.any(Date), publishedTo: expect.any(Date) });
    expect(screen.getByText("每日平均 14.3 次")).toBeInTheDocument();
    expect(screen.getByText("Google 70%")).toBeInTheDocument();
    expect(screen.getByText("成長 1 篇・衰退 0 篇")).toBeInTheDocument();
    expect(screen.getByText("+100%")).toBeInTheDocument();
    expect(screen.getByText(/2025-01-01/)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "分類篩選" })).toHaveValue("cat-1");
  });

  it("套用篩選時保留期間與管道", async () => {
    const { container } = await siteStats({ days: "90", channel: "Direct", tag: "tag-1", post: "1" });
    const hidden = [...container.querySelectorAll<HTMLInputElement>("input[type=hidden]")].map(({ name, value }) => [name, value]);
    expect(hidden).toEqual([["days", "90"], ["channel", "Direct"]]);
  });

  it("表格放在可鍵盤捲動的具名區域", async () => {
    await siteStats();
    expect(screen.getByText("本站瀏覽紀錄（非 GA4）")).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "本站瀏覽紀錄篩選" })).toBeInTheDocument();
    const region = screen.getByRole("region", { name: "本站瀏覽紀錄資料表" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });

  it("GA4 可用時預設收合，讀不到或已篩選時展開", async () => {
    const isOpen = async (params: Record<string, string>) => {
      const { container, unmount } = await siteStats(params);
      const open = container.querySelector("details")!.open;
      unmount();
      return open;
    };
    expect(await isOpen({})).toBe(true);
    (trafficReportQueries.getSessions as any).mockResolvedValue({ status: "ok" });
    expect(await isOpen({})).toBe(false);
    expect(await isOpen({ tag: "tag-1" })).toBe(true);
  });

  it("只有具敏感權限者看得到訪客瀏覽明細", async () => {
    const { unmount } = await siteStats({}, true);
    expect(screen.getByRole("link", { name: "訪客瀏覽明細" })).toHaveAttribute("href", "/admin/analytics/posts/1?days=28");
    unmount();
    await siteStats({}, false);
    expect(screen.getByText("Test Post")).toBeInTheDocument();
    expect(screen.queryByText("訪客瀏覽明細")).not.toBeInTheDocument();
  });
});

describe("訪客瀏覽明細頁", () => {
  const PATH = "/admin/analytics/posts/1";
  const summary = {
    views: 150,
    visitors: 90,
    sources: [
      { source: "facebook", name: "Facebook", count: 100 },
      { source: "unrecorded", name: "未記錄來源", count: 40 },
      { source: "others", name: "其他", count: 10 },
    ],
    devices: [{ deviceType: "MOBILE", count: 120 }, { deviceType: "DESKTOP", count: 30 }],
    days: [{ date: "2026-07-17", count: 0 }, { date: "2026-07-18", count: 150 }],
    daysTruncated: false,
  };
  const show = async (searchParams: Record<string, string | string[]> = {}) =>
    render(await AdminPostEventBrowserPage({ params: Promise.resolve({ postId: "1" }), searchParams: Promise.resolve(searchParams) }));
  const linkQuery = (name: string | RegExp) => {
    const url = new URL(screen.getByRole("link", { name }).getAttribute("href")!, "http://localhost");
    expect(url.pathname).toBe(PATH);
    return Object.fromEntries(url.searchParams);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: new Date("2026-07-18T12:00:00.000Z"), toFake: ["Date"] });
    (getSession as any).mockResolvedValue(mockSession);
    (analyticsQueries.getPostSummary as any).mockResolvedValue(mockPostSummary);
    (analyticsQueries.listPostViewEvents as any).mockResolvedValue(mockEvents);
    (analyticsQueries.summarizePostViewEvents as any).mockResolvedValue(summary);
  });
  afterEach(() => vi.useRealTimers());

  it("先顯示摘要再顯示逐筆資料，並說明與 GA4 不同", async () => {
    const { container } = await show({ days: "7" });
    const region = screen.getByRole("region", { name: "訪客瀏覽明細資料表" });
    const heading = screen.getByRole("heading", { name: "瀏覽摘要" });
    expect(heading.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container).toHaveTextContent("瀏覽次數150");
    expect(container).toHaveTextContent("不重複訪客90");
    expect(container).toHaveTextContent(/本站記錄.*GA4 不同/);
    expect(region).toHaveAttribute("tabindex", "0");
  });

  it("預設期間依台北日曆日計算並包含今天，摘要與明細查詢相同條件", async () => {
    await show({ days: "7", source: "facebook", deviceType: "MOBILE", ip: "1.2", ua: "Chrome", ref: "fb" });
    const conditions = {
      postId: "1", from: new Date("2026-07-11T16:00:00.000Z"), to: undefined, source: "facebook", deviceType: "MOBILE",
      ipMode: "contains", ip: "1.2", userAgent: "Chrome", referer: "fb",
    };
    expect(analyticsQueries.summarizePostViewEvents).toHaveBeenCalledWith(conditions);
    expect(analyticsQueries.listPostViewEvents).toHaveBeenCalledWith({ ...conditions, page: 1, pageSize: 50 });
  });

  it("舊連結的 ISO 起訖時間仍有效，再選日期時取兩者重疊的範圍", async () => {
    await show({ from: "2026-07-10T00:00:00Z", to: "2026-07-18T04:00:00Z", date: "2026-07-18" });
    expect(analyticsQueries.summarizePostViewEvents).toHaveBeenCalledWith(expect.objectContaining({
      from: new Date("2026-07-17T16:00:00.000Z"), to: new Date("2026-07-18T04:00:00.000Z"),
    }));
  });

  describe("起訖時間", () => {
    beforeEach(() => vi.stubEnv("TZ", "America/New_York"));
    afterEach(() => vi.unstubAllEnvs());

    it.each([
      ["沒有時區時為台北時間，結束時間涵蓋整分鐘", "2026-07-10T09:00", "2026-07-10T18:30", "2026-07-10T01:00:00.000Z", "2026-07-10T10:30:59.999Z", "2026-07-10T09:00", "2026-07-10T18:30"],
      ["有秒數時涵蓋整秒", "2026-07-10T09:00:05", "2026-07-10T18:30:10", "2026-07-10T01:00:05.000Z", "2026-07-10T10:30:10.999Z", "2026-07-10T09:00:05", "2026-07-10T18:30:10"],
      ["只有日期時涵蓋台北整天", "2026-07-10", "2026-07-11", "2026-07-09T16:00:00.000Z", "2026-07-11T15:59:59.999Z", "2026-07-10T00:00", "2026-07-11T23:59"],
      ["帶時區的舊連結照原時區", "2026-07-10T00:00:00Z", "2026-07-10T04:00:30Z", "2026-07-10T00:00:00.000Z", "2026-07-10T04:00:30.000Z", "2026-07-10T08:00", "2026-07-10T12:00:30"],
    ])("%s", async (_name, from, to, expectedFrom, expectedTo, fromField, toField) => {
      await show({ from, to });
      expect(analyticsQueries.summarizePostViewEvents).toHaveBeenCalledWith(
        expect.objectContaining({ from: new Date(expectedFrom), to: new Date(expectedTo) }));
      expect(screen.getByLabelText("起始時間（台北時間）")).toHaveValue(fromField);
      expect(screen.getByLabelText("結束時間（台北時間）")).toHaveValue(toField);
    });
  });

  it.each([
    [{ date: "2026-07-18", from: "2026-07-01T00:00", to: "2026-07-02T00:00" }, "日期與起訖時間沒有重疊"],
    [{ date: "2026-07-01", days: "7" }, "日期不在所選期間內"],
    [{ from: "2026-07-05T00:00", to: "2026-07-02T00:00" }, "起始時間晚於結束時間"],
  ])("範圍沒有交集時說明原因，不顯示顛倒的期間：%o", async (searchParams, message) => {
    const { container } = await show(searchParams);
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/\d{4}-\d{2}-\d{2} 至 /);
  });

  describe("沿用條件", () => {
    const all = {
      days: "28", source: "facebook", deviceType: "MOBILE", date: "2026-07-18", from: "2026-07-01T00:00", to: "2026-07-18T20:00",
      ip: "1.2", ipMode: "equals", ua: "Chrome", ref: "fb", pageSize: "25",
    };

    it("送出篩選表單時保留期間、來源與日期等全部條件", async () => {
      await show({ ...all, page: "2" });
      const form = screen.getByRole<HTMLFormElement>("form", { name: "瀏覽明細篩選" });
      expect(Object.fromEntries(new FormData(form))).toEqual(all);
    });

    it("換頁保留全部條件", async () => {
      await show(all);
      expect(linkQuery("下一頁")).toEqual({ ...all, page: "2" });
    });

    it.each(["7", "28", "90"])("切換為 %s 天時移除起訖時間、日期與頁碼，其餘保留", async (days) => {
      await show({ ...all, page: "2" });
      const { from: _from, to: _to, date: _date, ...kept } = all;
      expect(linkQuery(`${days} 天`)).toEqual({ ...kept, days });
    });
  });

  it("點來源、裝置或日期加上該條件，保留其他條件並回到第一頁", async () => {
    await show({ days: "28", ua: "Chrome", page: "3" });
    expect(linkQuery(/^Facebook/)).toEqual({ days: "28", ua: "Chrome", source: "facebook" });
    expect(linkQuery(/^未記錄來源/)).toEqual({ days: "28", ua: "Chrome", source: "unrecorded" });
    expect(linkQuery(/^手機/)).toEqual({ days: "28", ua: "Chrome", deviceType: "MOBILE" });
    expect(linkQuery("2026-07-18")).toEqual({ days: "28", ua: "Chrome", date: "2026-07-18" });
    // 「其他」是多個來源的合計，沒有單一條件可套用
    expect(screen.queryByRole("link", { name: /^其他/ })).not.toBeInTheDocument();
  });

  it("已套用的條件可逐項取消", async () => {
    await show({ days: "28", source: "news.example.net", deviceType: "MOBILE", date: "2026-07-18" });
    expect(linkQuery("取消篩選：來源 news.example.net")).toEqual({ days: "28", deviceType: "MOBILE", date: "2026-07-18" });
    expect(linkQuery("取消篩選：裝置 手機")).toEqual({ days: "28", source: "news.example.net", date: "2026-07-18" });
    expect(linkQuery("取消篩選：日期 2026-07-18")).toEqual({ days: "28", source: "news.example.net", deviceType: "MOBILE" });
    expect(linkQuery("全部清除")).toEqual({ days: "28" });
  });

  it("無效或重複的參數不影響頁面，也不列為已套用的條件", async () => {
    await show({ deviceType: "PHONE", date: "昨天", from: "abc", source: ["facebook", "line"] });
    expect(analyticsQueries.summarizePostViewEvents).toHaveBeenCalledWith(expect.objectContaining({ source: "facebook", deviceType: undefined }));
    expect(screen.getAllByRole("link", { name: /^取消篩選/ })).toHaveLength(1);
  });

  it("逐筆預設只顯示時間、來源與裝置，展開才看得到 User-Agent 與遮蔽後的 IP", async () => {
    const { container } = await show();
    const table = within(screen.getByRole("region", { name: "訪客瀏覽明細資料表" }));
    expect(table.getByText("2025-01-01 18:00:00")).toBeVisible();
    expect(table.getByText("未記錄來源")).toBeVisible();
    expect(table.getByText("電腦")).toBeVisible();
    expect(table.getByText("Mozilla Chrome")).not.toBeVisible();
    expect(table.getByText("127.0.0.xxx")).not.toBeVisible();
    expect(container).not.toHaveTextContent("127.0.0.1");

    table.getByText("Mozilla Chrome").closest("details")!.open = true;
    expect(table.getByText("Mozilla Chrome")).toBeVisible();
    expect(table.getByText("127.0.0.xxx")).toBeVisible();
  });

  it("沒有符合的資料時說明，不顯示空白圖表", async () => {
    (analyticsQueries.listPostViewEvents as any).mockResolvedValue({ total: 0, page: 1, pageSize: 50, totalPages: 1, events: [] });
    (analyticsQueries.summarizePostViewEvents as any).mockResolvedValue({ views: 0, visitors: 0, sources: [], devices: [], days: [], daysTruncated: false });
    await show();
    expect(screen.getByText("這段期間沒有符合條件的瀏覽。")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "每日趨勢" })).not.toBeInTheDocument();
  });

  it("沒有敏感權限時拒絕存取，也不查詢", async () => {
    (getSession as any).mockResolvedValue({
      user: { roleId: "analyst", email: "analyst@example.com", permissions: ["analytics:view"] },
    });
    await show({ days: "7" });

    expect(screen.getByRole("heading", { name: "無法存取此頁面" })).toBeInTheDocument();
    expect(analyticsQueries.getPostSummary).not.toHaveBeenCalled();
    expect(analyticsQueries.listPostViewEvents).not.toHaveBeenCalled();
    expect(analyticsQueries.summarizePostViewEvents).not.toHaveBeenCalled();
  });

  it("文章不存在時回到流量分析", async () => {
    (analyticsQueries.getPostSummary as any).mockResolvedValue(null);
    await expect(show()).rejects.toThrow("Redirected");
    expect(redirect).toHaveBeenCalledWith("/admin/analytics");
  });
});
