import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TrafficConnectionStatus } from "@/components/admin/traffic-connection-status";
import { trafficReportQueries } from "@/lib/server-queries";

vi.mock("@/lib/server-queries", () => ({ trafficReportQueries: { getSessions: vi.fn(), getSearchPages: vi.fn() } }));

const loaded = {
  status: "ok" as const,
  period: { startDate: "2026-12-02", endDate: "2026-12-29", previousStartDate: "2026-11-04", previousEndDate: "2026-12-01" },
  fetchedAt: new Date("2026-12-30T01:00:00Z"),
};
const session = (date: string, sessions: number) => ({
  date, sessions, landingPage: "/", channel: "Direct", sourceMedium: "(direct) / (none)", device: "mobile", engagedSessions: 0, engagementSeconds: 0, keyEvents: 0,
});
const show = async () => render(await TrafficConnectionStatus());

describe("Google 資料連線狀態", () => {
  beforeEach(() => {
    vi.mocked(trafficReportQueries.getSessions).mockResolvedValue({ status: "unconfigured", missing: ["GA4_PROPERTY_ID"] });
    vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ status: "unconfigured", missing: ["SEARCH_CONSOLE_SITE_URL"] });
  });

  it("未設定時列出缺少的設定，不顯示錯誤或 0", async () => {
    await show();
    expect(screen.getAllByText(/尚未設定/)).toHaveLength(2);
    expect(screen.getByText("GA4_PROPERTY_ID")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/0 次/)).not.toBeInTheDocument();
  });

  it("一方失敗時顯示原因，另一方照常顯示", async () => {
    vi.mocked(trafficReportQueries.getSessions).mockResolvedValue({ status: "failed", code: "PERMISSION" });
    vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ ...loaded, rows: [{ page: "https://example.com/", clicks: 1, impressions: 2, position: 3 }] });
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent("沒有這個資源的檢視權限");
    expect(screen.getByText(/1 個網頁有搜尋曝光/)).toBeInTheDocument();
    expect(screen.getByText(/最近兩三天的資料可能尚未完整/)).toBeInTheDocument();
  });

  it("進站次數只計算本期，並顯示台北讀取時間", async () => {
    vi.mocked(trafficReportQueries.getSessions).mockResolvedValue({ ...loaded, rows: [session("2026-12-01", 100), session("2026-12-02", 3), session("2026-12-29", 4)] });
    await show();
    expect(screen.getByText(/進站 7 次/)).toBeInTheDocument();
    expect(screen.getByText(/2026-12-30 09:00:00/)).toBeInTheDocument();
  });
});
