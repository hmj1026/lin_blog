import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardTraffic } from "@/components/admin/traffic/dashboard-traffic";
import { postsQueries, trafficReportQueries } from "@/lib/server-queries";
import { getSiteUrl } from "@/lib/utils/url";
import { DEFAULT_ADVICE_RULES } from "@/modules/traffic-reports/client";

vi.mock("@/lib/server-queries", () => ({
  postsQueries: { listPublishedWithFormerSlugs: vi.fn() },
  trafficReportQueries: { getSessions: vi.fn(), getSearchPages: vi.fn(), getAdviceRules: vi.fn() },
}));

const loaded = {
  status: "ok" as const,
  period: { startDate: "2026-12-02", endDate: "2026-12-29", previousStartDate: "2026-11-04", previousEndDate: "2026-12-01" },
  fetchedAt: new Date("2026-12-30T01:00:00Z"),
};
const session = (slug: string, sessions: number, engagedSessions: number, overrides: object = {}) => ({
  date: "2026-12-29", landingPage: `/blog/${slug}`, channel: "Organic Search", sourceMedium: "google / organic", device: "mobile",
  sessions, engagedSessions, engagementSeconds: 0, keyEvents: 1, ...overrides,
});
/** a1 進站最多且互動率正常，a2 到 a6 依序遞減且互動率偏低。 */
const ROWS = [
  session("a1", 1000, 800),
  ...[2, 3, 4, 5, 6].map((index) => session(`a${index}`, 100 - index, 10, { channel: "Organic Social", sourceMedium: "facebook / social" })),
  session("a1", 40, 10, { date: "2026-12-01" }),
];
const show = async () => render(await DashboardTraffic());
const region = (name: string) => screen.getByRole("region", { name });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(trafficReportQueries.getSessions).mockResolvedValue({ ...loaded, rows: ROWS });
  vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ ...loaded, rows: [] });
  vi.mocked(trafficReportQueries.getAdviceRules).mockResolvedValue(DEFAULT_ADVICE_RULES);
  vi.mocked(postsQueries.listPublishedWithFormerSlugs).mockResolvedValue(
    [1, 2, 3, 4, 5, 6, 7].map((index) => ({ id: `p${index}`, type: "ARTICLE" as const, slug: `a${index}`, title: `文章${index}`, formerSlugs: [] })));
});

describe("儀表板的流量區塊", () => {
  it("固定讀取近 28 天，摘要列出本期、前期與最大來源", async () => {
    await show();
    expect(trafficReportQueries.getSessions).toHaveBeenCalledWith({ days: 28 });
    const summary = region("近 28 天流量");
    expect(summary).toHaveTextContent("進站次數1,480前期 40");
    expect(summary).toHaveTextContent("互動率57%前期 25%");
    expect(summary).toHaveTextContent("讀者行動6前期 1");
    expect(summary).toHaveTextContent("最大來源自然搜尋占 68%");
    expect(summary).toHaveTextContent("資料更新至 2026-12-29");
    expect(within(summary).getByRole("link", { name: "查看完整流量分析" })).toHaveAttribute("href", "/admin/analytics");
  });

  it("點管道開啟流量分析並套用該管道", async () => {
    await show();
    expect(within(region("讀者從哪裡來")).getByRole("link", { name: /自然社群/ })).toHaveAttribute("href", "/admin/analytics?channel=Organic+Social");
  });

  it("熱門文章列出進站最多的 5 篇，連到該篇的側欄", async () => {
    await show();
    const links = within(region("熱門文章")).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["文章1", "文章2", "文章3", "文章4", "文章5"]);
    expect(links[0]).toHaveAttribute("href", "/admin/analytics?post=p1");
  });

  it("建議最多 3 篇，進站多的優先，並說明原因", async () => {
    await show();
    const items = within(region("建議檢查的文章")).getAllByRole("listitem");
    expect(items.map((item) => within(item).getByRole("link").textContent)).toEqual(["文章2", "文章3", "文章4"]);
    expect(items[0]).toHaveTextContent("互動率 10%，低於全站 57%檢查開頭是否回答讀者的問題");
  });

  it("讀不到 Search Console 時註明，其他建議照常", async () => {
    vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ status: "unconfigured", missing: ["SEARCH_CONSOLE_SITE_URL"] });
    await show();
    expect(region("建議檢查的文章")).toHaveTextContent("未判斷搜尋點擊率");
    expect(region("建議檢查的文章")).toHaveTextContent("文章2");
  });

  it("依文章網址對應搜尋資料，改過代稱的文章合併新舊網址", async () => {
    vi.mocked(postsQueries.listPublishedWithFormerSlugs).mockResolvedValue([
      { id: "p1", type: "ARTICLE", slug: "a1", title: "文章1", formerSlugs: ["舊名"] },
      { id: "p2", type: "ARTICLE", slug: "a2", title: "文章2", formerSlugs: [] },
    ]);
    const page = (slug: string, clicks: number, impressions: number) => ({ page: `${getSiteUrl()}/blog/${encodeURIComponent(slug)}`, clicks, impressions, position: 1 });
    // 只算新網址時文章 1 的曝光低於平均，不會出現這項建議
    vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ ...loaded, rows: [page("a1", 1, 100), page("舊名", 9, 900), page("a2", 90, 500)] });
    await show();
    expect(within(region("建議檢查的文章")).getAllByRole("listitem")[0]).toHaveTextContent("文章1搜尋曝光高，但點擊率 1.0%，低於全站 6.7%檢查標題與搜尋描述");
  });

  it("沒有任何文章達到判斷門檻時，不說成沒有需要檢查的文章", async () => {
    vi.mocked(trafficReportQueries.getSessions).mockResolvedValue({ ...loaded, rows: [session("a1", 20, 5), session("a2", 20, 5)] });
    await show();
    expect(region("建議檢查的文章")).toHaveTextContent("每篇文章的進站次數都還不夠，先不判斷");
  });

  it("沒有符合條件的文章時說明", async () => {
    vi.mocked(trafficReportQueries.getSessions).mockResolvedValue({ ...loaded, rows: [session("a1", 100, 60)] });
    await show();
    expect(region("建議檢查的文章")).toHaveTextContent("目前沒有需要優先檢查的文章");
  });

  it.each([
    ["未滿 30 次進站", { ...loaded, rows: [session("a1", 29, 20)] }, "GA4 資料累積中，目前 29 次進站"],
    ["沒有任何進站", { ...loaded, rows: [] }, "GA4 資料累積中，目前 0 次進站"],
    ["讀取失敗", { status: "failed" as const, code: "PERMISSION" as const }, "沒有這個資源的檢視權限"],
    ["尚未設定", { status: "unconfigured" as const, missing: ["GA4_PROPERTY_ID"] }, "尚未設定 Google Analytics（GA4）"],
  ])("%s時只顯示說明，隱藏圖表與文章", async (_name, report, message) => {
    vi.mocked(trafficReportQueries.getSessions).mockResolvedValue(report);
    await show();
    expect(region("近 28 天流量")).toHaveTextContent(message);
    for (const name of ["進站趨勢", "讀者從哪裡來", "熱門文章", "建議檢查的文章"]) expect(screen.queryByRole("region", { name })).not.toBeInTheDocument();
  });
});
