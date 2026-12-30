import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import AdminTrafficPage from "@/app/(admin)/admin/analytics/page";
import { SiteViewStats } from "@/components/admin/traffic/site-view-stats";
import AdminPostEventBrowserPage, {
  deriveDefaultFromDate,
} from "@/app/(admin)/admin/analytics/posts/[postId]/page";
import { analyticsQueries, trafficReportQueries } from "@/lib/server-queries";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { postsQueries } from "@/lib/server-queries";

// Mock dependencies
vi.mock("@/modules/analytics", () => ({
  DEVICE_TYPES: ["DESKTOP", "MOBILE", "TABLET", "BOT", "OTHER"],
  isDeviceType: (v: string) => ["DESKTOP", "MOBILE", "TABLET", "BOT", "OTHER"].includes(v),
  maskIpAddress: (ip: string | null) => ip ? "127.0.0.xxx" : "—",
}));

vi.mock("@/lib/server-queries", () => ({
  analyticsQueries: {
    listPostAnalyticsSummary: vi.fn(),
    getPostSummary: vi.fn(),
    listPostViewEvents: vi.fn(),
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
      deviceType: "desktop",
      ip: "127.0.0.1",
      userAgent: "Chrome",
      referer: "Google",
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

describe("Admin Post Event Browser Page", () => {
  const params = Promise.resolve({ postId: "1" });

  beforeEach(() => {
    vi.clearAllMocks();
    (getSession as any).mockResolvedValue(mockSession);
    (analyticsQueries.getPostSummary as any).mockResolvedValue(mockPostSummary);
    (analyticsQueries.listPostViewEvents as any).mockResolvedValue(mockEvents);
  });

  it("derives the default from date from the current request time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-18T12:00:00.000Z"));

    expect(deriveDefaultFromDate(7)).toEqual(new Date("2026-07-11T12:00:00.000Z"));

    vi.useRealTimers();
  });

  it("訪客瀏覽明細表格放在可鍵盤捲動的具名區域", async () => {
    render(await AdminPostEventBrowserPage({ params, searchParams: Promise.resolve({ days: "7" }) }));
    const region = screen.getByRole("region", { name: "訪客瀏覽明細資料表" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });

  it("renders event details", async () => {
    const searchParams = Promise.resolve({ days: "7" });
    const ui = await AdminPostEventBrowserPage({ params, searchParams });
    render(ui);

    expect(screen.getByText("訪客瀏覽明細")).toBeInTheDocument();
    expect(screen.getByText(/Test Post/)).toBeInTheDocument();
    expect(screen.getByText("Chrome")).toBeInTheDocument();
    expect(screen.getByText("127.0.0.xxx")).toBeInTheDocument();
    expect(screen.queryByText("127.0.0.1")).not.toBeInTheDocument();
  });

  it("does not query or render raw events without sensitive permission", async () => {
    (getSession as any).mockResolvedValue({
      user: { roleId: "analyst", email: "analyst@example.com", permissions: ["analytics:view"] },
    });

    const ui = await AdminPostEventBrowserPage({ params, searchParams: Promise.resolve({ days: "7" }) });
    render(ui);

    expect(screen.getByRole("heading", { name: "無法存取此頁面" })).toBeInTheDocument();
    expect(analyticsQueries.getPostSummary).not.toHaveBeenCalled();
    expect(analyticsQueries.listPostViewEvents).not.toHaveBeenCalled();
  });

  it("redirects if post not found", async () => {
    (analyticsQueries.getPostSummary as any).mockResolvedValue(null);
    try {
      await AdminPostEventBrowserPage({ params, searchParams: Promise.resolve({}) });
    } catch (e: any) {
      expect(e.message).toBe("Redirected");
    }
    expect(redirect).toHaveBeenCalledWith("/admin/analytics");
  });
});
