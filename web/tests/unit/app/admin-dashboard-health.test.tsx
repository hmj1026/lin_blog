import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import AdminDashboardPage from "@/app/(admin)/admin/page";
import { getSession } from "@/lib/auth";
import { postsQueries, siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({
  postsQueries: {
    countActivePosts: vi.fn(async () => 0), countActiveCategories: vi.fn(async () => 0), countActiveTags: vi.fn(async () => 0),
    listAdminPosts: vi.fn(async () => ({ data: [], pagination: { total: 0 } })),
    listPublishedPosts: vi.fn(async () => []), listPublishedPostsByIds: vi.fn(async () => []), listActiveCategories: vi.fn(async () => []),
    countPublishedUncategorized: vi.fn(async () => 2), getPostById: vi.fn(async () => null),
  },
  securityAdminQueries: { countActiveUsers: vi.fn(async () => 0) },
  analyticsQueries: { countViews: vi.fn(async () => 0), listPostAnalyticsSummary: vi.fn(async () => []) },
  inquiryQueries: { unreadSummary: vi.fn(async () => ({ total: 0, latest: [] })) },
  siteAppearanceQueries: { getLayout: vi.fn(async () => "EDITORIAL"), getHomepage: vi.fn() },
  siteSettingsQueries: { getDefault: vi.fn(async () => ({ showCases: true })) },
}));
vi.mock("@/components/admin/dashboard-charts", () => ({ DashboardCharts: () => <div>圖表</div> }));
vi.mock("@/components/admin/dashboard-work-summary", () => ({ DashboardWorkSummary: () => <div>工作摘要</div> }));
vi.mock("@/components/admin/dashboard-inquiries", () => ({ DashboardInquiries: () => null }));

const ADMIN = ["admin:access", "posts:write", "pages:draft", "settings:manage"];
const signIn = (...permissions: string[]) =>
  vi.mocked(getSession).mockResolvedValue({ user: { email: "a@b.c", permissions } } as never);
const health = () => screen.getByRole("region", { name: "首頁健康提醒" });
const links = () => within(health()).getAllByRole("link").map((link) => link.getAttribute("href"));

describe("儀表板的首頁健康提醒", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue(DEFAULT_HOMEPAGE);
    vi.mocked(siteAppearanceQueries.getLayout).mockResolvedValue("EDITORIAL" as never);
    vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue({ showCases: true } as never);
  });

  it("管理者看到各項原因、目前數量與處理入口", async () => {
    signIn(...ADMIN);
    render(await AdminDashboardPage());

    expect(health()).toHaveTextContent("編輯精選目前顯示 0 篇");
    expect(health()).toHaveTextContent("沒有已公開的生活文章（目前 0 篇）");
    expect(health()).toHaveTextContent("2 篇已發布文章未分類");
    expect(health()).toHaveTextContent("尚未指定精選案例（目前 0 篇）");
    expect(links()).toEqual(["/admin/appearance", "/admin/posts/new", "/admin/posts?status=PUBLISHED&category=none", "/admin/appearance"]);
    expect(health()).not.toHaveTextContent("切換版型前的準備項目");
    expect(health()).toHaveTextContent("依已發布的首頁設定判斷");
  });

  it("編輯者只看到自己能處理的項目；案例頁關閉需要首頁編輯權限", async () => {
    signIn("admin:access", "posts:write");
    vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue({ showCases: false } as never);
    render(await AdminDashboardPage());

    expect(links()).toEqual(["/admin/posts/new", "/admin/posts?status=PUBLISHED&category=none"]);
    expect(health()).not.toHaveTextContent("編輯精選");
    expect(health()).not.toHaveTextContent("案例");
  });

  it.each(["settings:manage", "pages:draft"])("案例頁關閉時引導有 %s 的人到導覽開關", async (permission) => {
    signIn("admin:access", permission);
    vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue({ showCases: false } as never);
    render(await AdminDashboardPage());

    expect(health()).toHaveTextContent("案例頁已關閉");
    expect(links()).toContain("/admin/appearance#navigation-switches");
  });

  it("啟用經典版時標示為切換版型前的準備項目", async () => {
    signIn(...ADMIN);
    vi.mocked(siteAppearanceQueries.getLayout).mockResolvedValue("CLASSIC" as never);
    render(await AdminDashboardPage());

    expect(health()).toHaveTextContent("切換版型前的準備項目");
    expect(health()).toHaveTextContent("不影響目前的網站");
  });

  it("只有分析權限者不顯示提醒，也不查詢首頁內容", async () => {
    signIn("admin:access", "analytics:view");
    render(await AdminDashboardPage());

    expect(screen.queryByRole("region", { name: "首頁健康提醒" })).toBeNull();
    expect(siteAppearanceQueries.getHomepage).not.toHaveBeenCalled();
    expect(postsQueries.countPublishedUncategorized).not.toHaveBeenCalled();
  });

  it("讀取失敗時只有提醒區塊顯示錯誤，其餘照常", async () => {
    signIn(...ADMIN, "analytics:view");
    vi.mocked(siteAppearanceQueries.getHomepage).mockRejectedValue(new Error("db down"));
    render(await AdminDashboardPage());

    expect(within(health()).getByText(/暫時無法讀取/)).toBeVisible();
    expect(screen.getByText("工作摘要")).toBeVisible();
    expect(screen.getByText("圖表")).toBeVisible();
  });

  it("沒有可列的項目時說明沒有需要處理的內容", async () => {
    signIn("admin:access", "posts:write");
    vi.mocked(postsQueries.countPublishedUncategorized).mockResolvedValueOnce(0);
    vi.mocked(postsQueries.listPublishedPosts).mockResolvedValueOnce([{ id: "p" }] as never);
    render(await AdminDashboardPage());

    expect(health()).toHaveTextContent("沒有需要你處理的首頁項目");
  });
});
