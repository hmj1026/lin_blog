import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SearchTerms } from "@/components/admin/traffic/search-terms";
import { axisTicks } from "@/components/admin/traffic/session-trend";
import { ChannelFilter, SearchConsoleNotice, TrafficOverview } from "@/components/admin/traffic/traffic-overview";
import { trafficHref } from "@/components/admin/traffic/traffic-params";
import { postsQueries, trafficReportQueries } from "@/lib/server-queries";
import { DEFAULT_ADVICE_RULES } from "@/modules/traffic-reports/client";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/server-queries", () => ({
  postsQueries: { listPublishedWithFormerSlugs: vi.fn() },
  trafficReportQueries: { getSessions: vi.fn(), getSearchPages: vi.fn(), getSearchQueries: vi.fn(), getAdviceRules: vi.fn() },
}));
// 非同步的伺服器元件無法在測試環境巢狀渲染，另外單獨測試
vi.mock("@/components/admin/traffic/search-terms", async (original) => {
  const actual = await original<typeof import("@/components/admin/traffic/search-terms")>();
  return { SearchTerms: Object.assign(() => null, { actual: actual.SearchTerms }) };
});

const loaded = {
  status: "ok" as const,
  period: { startDate: "2026-12-02", endDate: "2026-12-29", previousStartDate: "2026-11-04", previousEndDate: "2026-12-01" },
  fetchedAt: new Date("2026-12-30T01:00:00Z"),
};
const session = (overrides: object = {}) => ({
  date: "2026-12-29", landingPage: "/blog/smp", channel: "Organic Search", sourceMedium: "google / organic", device: "mobile",
  sessions: 8, engagedSessions: 4, engagementSeconds: 800, keyEvents: 1, ...overrides,
});
const ROWS = [
  session(),
  session({ landingPage: "/blog/ads", channel: "Organic Social", sourceMedium: "facebook / social", sessions: 5, engagedSessions: 5, engagementSeconds: 5 }),
  session({ landingPage: "/", channel: "Direct", sourceMedium: "(direct) / (none)", sessions: 3 }),
];
const show = async (params: Record<string, string> = {}, canAudit = true) => render(await TrafficOverview({ params, canAudit }));
const articleRows = () => within(screen.getByRole("region", { name: "文章表現資料表" })).getAllByRole("row").slice(1).map((row) => row.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(trafficReportQueries.getSessions).mockResolvedValue({ ...loaded, rows: ROWS });
  vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ ...loaded, rows: [] });
  vi.mocked(trafficReportQueries.getAdviceRules).mockResolvedValue(DEFAULT_ADVICE_RULES);
  vi.mocked(postsQueries.listPublishedWithFormerSlugs).mockResolvedValue([
    { id: "p1", type: "ARTICLE", slug: "smp", title: "紋髮會痛嗎", formerSlugs: [] },
    { id: "p2", type: "ARTICLE", slug: "ads", title: "關鍵字分組", formerSlugs: [] },
    { id: "p3", type: "ARTICLE", slug: "new", title: "剛發布", formerSlugs: [] },
  ]);
});

describe("流量分析", () => {
  it.each([
    [{ status: "failed", code: "PERMISSION" } as const, /沒有這個資源的檢視權限/],
    [{ status: "unconfigured" as const, missing: ["GA4_PROPERTY_ID"] }, /尚未設定.*GA4_PROPERTY_ID/],
  ])("讀不到 GA4 時說明原因，不顯示數字", async (report, message) => {
    vi.mocked(trafficReportQueries.getSessions).mockResolvedValue(report);
    const { container } = await show();
    expect(container).toHaveTextContent(message);
    expect(screen.queryByText("進站趨勢")).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent(/0 次/);
  });

  it("顯示期間、台北讀取時間與全部管道的總數", async () => {
    const { container } = await show();
    expect(container).toHaveTextContent("2026-12-02 至 2026-12-29，讀取時間 2026-12-30 09:00:00");
    expect(container).toHaveTextContent("全部管道，每日進站次數，共 16 次（前期 0 次）");
  });

  it("選擇管道後展開來源明細，趨勢與文章只看該管道", async () => {
    const { container } = await show({ channel: "Organic Social" });
    expect(within(screen.getByRole("region", { name: "自然社群的來源明細" })).getByText("Facebook")).toBeInTheDocument();
    expect(container).toHaveTextContent("自然社群，每日進站次數，共 5 次");
    expect(screen.getByRole("link", { expanded: true })).toHaveAttribute("href", "/admin/analytics");
    expect(articleRows()[0]).toContain("關鍵字分組");
    const title = screen.getByRole("link", { name: "紋髮會痛嗎" });
    expect(screen.getByRole("link", { name: /查看成效.*紋髮會痛嗎/ })).toHaveAttribute("href", title.getAttribute("href"));
  });

  it("文章依指定欄位排序，沒有資料的排在最後，其他頁面固定在最末列", async () => {
    await show({ sort: "engagementRate", order: "asc" });
    expect(articleRows()).toEqual(["紋髮會痛嗎", "關鍵字分組", "剛發布", "首頁與其他頁面"].map((title) => expect.stringMatching(new RegExp(`^${title}`))));
    expect(screen.getByRole("columnheader", { name: /互動率/ })).toHaveAttribute("aria-sort", "ascending");
    expect(articleRows()[2]).toContain("—");
  });

  it("文章側欄列出全部管道的來源，並複製帶來源標記的連結", async () => {
    const user = userEvent.setup();
    await show({ post: "p1", channel: "Direct", days: "28" });
    const dialog = screen.getByRole("dialog", { name: "紋髮會痛嗎" });
    expect(within(dialog).getByText("Google")).toBeInTheDocument();
    expect(within(dialog).getByText("1 分 40 秒")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "訪客瀏覽明細" })).toHaveAttribute("href", "/admin/analytics/posts/p1?days=28");

    expect(within(dialog).getByRole("link", { name: "查看文章" })).toHaveAttribute("target", "_blank");
    await user.click(within(dialog).getByRole("button", { name: "複製 Facebook 連結" }));
    expect(await navigator.clipboard.readText()).toMatch(/\/blog\/smp\?utm_source=facebook&utm_medium=social&utm_campaign=smp$/);
    expect(within(dialog).getByRole("status")).toHaveTextContent("已複製 Facebook 分享連結");

    await user.click(within(dialog).getByRole("button", { name: "關閉" }));
    expect(push).toHaveBeenCalledWith("/admin/analytics?channel=Direct&days=28", { scroll: false });
  });

  it("建議依近 28 天判斷，不受期間與管道影響，並顯示在表格與側欄", async () => {
    vi.mocked(trafficReportQueries.getSessions).mockImplementation(async ({ days }) => ({
      ...loaded, rows: days === 28 ? [session({ sessions: 40, engagedSessions: 4 }), session({ landingPage: "/", sessions: 200, engagedSessions: 180 })] : ROWS,
    }));
    await show({ post: "p1", days: "7", channel: "Direct" });
    expect(articleRows()[0]).toContain("紋髮會痛嗎查看成效建議：檢查開頭是否回答讀者的問題");
    expect(articleRows()[1]).toContain("資料還不夠，先不判斷");
    expect(screen.getByRole("dialog")).toHaveTextContent("近 28 天：互動率 10%，低於全站 77%");
  });

  it("讀不到近 28 天的資料時不顯示建議，其他內容照常", async () => {
    vi.mocked(trafficReportQueries.getSessions).mockImplementation(async ({ days }) =>
      days === 28 ? { status: "failed", code: "UNAVAILABLE" } : { ...loaded, rows: ROWS });
    const { container } = await show({ post: "p1", days: "7" });
    expect(container).not.toHaveTextContent(/先不判斷|建議：/);
    expect(container).toHaveTextContent("讀不到近 28 天的資料，暫時無法判斷建議");
    expect(screen.getByText("進站趨勢")).toBeInTheDocument();
  });

  it("沒有敏感權限時側欄不提供訪客瀏覽明細；不存在的文章不開啟側欄", async () => {
    const { unmount } = await show({ post: "p1" }, false);
    expect(screen.queryByRole("link", { name: "訪客瀏覽明細" })).not.toBeInTheDocument();
    unmount();
    await show({ post: "missing" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("改過網址的文章註明搜尋資料只含目前網址", async () => {
    const note = "這篇文章改過網址，搜尋資料只含目前的網址。";
    const { unmount } = await show({ post: "p1" });
    expect(screen.queryByText(note)).not.toBeInTheDocument();
    unmount();
    vi.mocked(postsQueries.listPublishedWithFormerSlugs).mockResolvedValue([{ id: "p1", type: "ARTICLE", slug: "smp", title: "紋髮會痛嗎", formerSlugs: ["old"] }]);
    await show({ post: "p1" });
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it("表頭隱藏的窄螢幕另有排序連結，再點一次改變方向", async () => {
    await show({ sort: "keyEvents" });
    const nav = within(screen.getByRole("navigation", { name: "文章排序" }));
    expect(nav.getByRole("link", { name: /讀者行動/ })).toHaveAttribute("href", "/admin/analytics?sort=keyEvents&order=asc");
    expect(nav.getByRole("link", { name: "互動率" })).toHaveAttribute("href", "/admin/analytics?sort=engagementRate");
  });

  it("網址指定不存在的管道時以原文顯示", async () => {
    render(await ChannelFilter({ params: { channel: "constructor" } }));
    expect(screen.getByRole("combobox", { name: "管道" })).toHaveDisplayValue("constructor");
  });

  it("管道選單以中文列出並立即套用", async () => {
    render(await ChannelFilter({ params: { days: "7", post: "p1" } }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "管道" }), "自然搜尋");
    expect(push).toHaveBeenCalledWith("/admin/analytics?days=7&channel=Organic+Search", { scroll: false });
  });

  it("Search Console 失敗時另外提示", async () => {
    vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ status: "failed", code: "API_DISABLED" });
    render(await SearchConsoleNotice({ params: {} }));
    expect(screen.getByRole("alert")).toHaveTextContent("無法讀取 Search Console：Google Cloud 專案尚未啟用這個 API。");
  });
});

describe("搜尋字詞", () => {
  const url = "https://example.com/blog/smp";
  const showTerms = async () => render(await (SearchTerms as unknown as { actual: typeof SearchTerms }).actual({ url, days: 28 }));

  it("顯示該頁總數與字詞", async () => {
    vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ ...loaded, rows: [{ page: url, clicks: 92, impressions: 2100, position: 6.84 }] });
    vi.mocked(trafficReportQueries.getSearchQueries).mockResolvedValue({ ...loaded, rows: [{ query: "紋髮 費用", clicks: 21, impressions: 540, position: 7.1 }] });
    const { container } = await showTerms();
    expect(container).toHaveTextContent("曝光 2,100 點擊 92 平均排名 6.8");
    expect(screen.getByRole("cell", { name: "紋髮 費用" })).toBeInTheDocument();
    expect(trafficReportQueries.getSearchQueries).toHaveBeenCalledWith({ days: 28, page: url });
  });

  it("沒有曝光時不查詢字詞，失敗時顯示原因", async () => {
    vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ ...loaded, rows: [] });
    const { unmount } = await showTerms();
    expect(screen.getByText(/這段期間沒有搜尋曝光/)).toBeInTheDocument();
    expect(trafficReportQueries.getSearchQueries).not.toHaveBeenCalled();
    unmount();
    vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ status: "failed", code: "UNAVAILABLE" });
    await showTerms();
    expect(screen.getByRole("alert")).toHaveTextContent("暫時無法連線到 Google");
  });
});

it.each([[0, [0, 1]], [3, [0, 1, 2, 3]], [33, [0, 10, 20, 30, 40]], [401, [0, 200, 400, 600]]])("最大值 %i 的刻度為 %j", (max, ticks) => {
  expect(axisTicks(max)).toEqual(ticks);
});

it("更新網址時保留其他條件，並移除空白的條件", () => {
  expect(trafficHref({ days: "7", channel: "Direct" }, { channel: undefined, post: "p1" })).toBe("/admin/analytics?days=7&post=p1");
  expect(trafficHref({}, {})).toBe("/admin/analytics");
});
