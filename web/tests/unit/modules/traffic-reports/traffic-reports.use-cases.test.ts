import { describe, expect, it, vi } from "vitest";
import { createTrafficReportUseCases } from "@/modules/traffic-reports/application/use-cases";
import type { SearchSource, SessionSource } from "@/modules/traffic-reports/application/ports";
import { TrafficReportError } from "@/modules/traffic-reports/domain/report";

const MINUTE = 60_000;
const SESSION = {
  date: "2026-12-29", landingPage: "/blog/smp", channel: "Direct", sourceMedium: "(direct) / (none)", device: "mobile",
  sessions: 2, engagedSessions: 1, engagementSeconds: 30, keyEvents: 0,
};

function setup(overrides: { sessions?: SessionSource; search?: SearchSource } = {}) {
  const clock = { now: Date.parse("2026-12-30T01:00:00Z") };
  const readSessions = vi.fn<SessionSource["readSessions"]>().mockResolvedValue([SESSION]);
  const readPages = vi.fn<SearchSource["readPages"]>().mockResolvedValue([]);
  const readQueries = vi.fn<SearchSource["readQueries"]>().mockResolvedValue([]);
  const warn = vi.fn();
  const reports = createTrafficReportUseCases({
    sessions: { status: "ready", source: overrides.sessions ?? { readSessions } },
    search: { status: "ready", source: overrides.search ?? { readPages, readQueries } },
    now: () => new Date(clock.now),
    warn,
  });
  return { clock, reports, readSessions, readPages, readQueries, warn };
}

describe("流量報表讀取", () => {
  it("讀取截至昨天（台北）的本期與同長前期", async () => {
    const { reports, readSessions } = setup();
    await expect(reports.getSessions({ days: 28 })).resolves.toEqual({
      status: "ok",
      rows: [SESSION],
      period: { startDate: "2026-12-02", endDate: "2026-12-29", previousStartDate: "2026-11-04", previousEndDate: "2026-12-01" },
      fetchedAt: new Date("2026-12-30T01:00:00Z"),
    });
    expect(readSessions).toHaveBeenCalledWith({ startDate: "2026-11-04", endDate: "2026-12-29" });
  });

  it("台北已跨日而 UTC 未跨日時，以台北日期為準", async () => {
    const { clock, reports } = setup();
    clock.now = Date.parse("2026-12-30T16:30:00Z");
    await expect(reports.getSessions({ days: 7 })).resolves.toMatchObject({ period: { endDate: "2026-12-30" } });
  });

  it("一小時內不重複查詢，同時的請求也只查一次", async () => {
    const { clock, reports, readSessions } = setup();
    await Promise.all([reports.getSessions({ days: 28 }), reports.getSessions({ days: 28 })]);
    clock.now += 59 * MINUTE;
    await reports.getSessions({ days: 28 });
    expect(readSessions).toHaveBeenCalledTimes(1);
    clock.now += 2 * MINUTE;
    await reports.getSessions({ days: 28 });
    expect(readSessions).toHaveBeenCalledTimes(2);
  });

  it("不同期間與不同文章分開快取", async () => {
    const { reports, readSessions, readQueries } = setup();
    await reports.getSessions({ days: 7 });
    await reports.getSessions({ days: 28 });
    expect(readSessions).toHaveBeenCalledTimes(2);
    await reports.getSearchQueries({ days: 28, page: "https://example.com/blog/a" });
    await reports.getSearchQueries({ days: 28, page: "https://example.com/blog/b" });
    expect(readQueries).toHaveBeenCalledTimes(2);
  });

  it("失敗時回報原因代碼，並在一分鐘後重試", async () => {
    const readSessions = vi.fn<SessionSource["readSessions"]>()
      .mockRejectedValueOnce(new TrafficReportError("PERMISSION"))
      .mockResolvedValueOnce([SESSION]);
    const { clock, reports, warn } = setup({ sessions: { readSessions } });
    await expect(reports.getSessions({ days: 28 })).resolves.toEqual({ status: "failed", code: "PERMISSION" });
    await reports.getSessions({ days: 28 });
    expect(readSessions).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledExactlyOnceWith("traffic_reports.read_failed", { report: "sessions", code: "PERMISSION" });
    clock.now += 61_000;
    await expect(reports.getSessions({ days: 28 })).resolves.toMatchObject({ status: "ok" });
  });

  it("未預期的錯誤不帶出原文", async () => {
    const readSessions = vi.fn<SessionSource["readSessions"]>().mockRejectedValue(new Error("private detail"));
    const { reports, warn } = setup({ sessions: { readSessions } });
    await expect(reports.getSessions({ days: 28 })).resolves.toEqual({ status: "failed", code: "UNAVAILABLE" });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("private detail");
  });

  it("GA4 未設定時不影響 Search Console", async () => {
    const readPages = vi.fn<SearchSource["readPages"]>().mockResolvedValue([]);
    const reports = createTrafficReportUseCases({
      sessions: { status: "unconfigured", missing: ["GA4_PROPERTY_ID"] },
      search: { status: "ready", source: { readPages, readQueries: vi.fn() } },
    });
    await expect(reports.getSessions({ days: 28 })).resolves.toEqual({ status: "unconfigured", missing: ["GA4_PROPERTY_ID"] });
    await expect(reports.getSearchPages({ days: 28 })).resolves.toMatchObject({ status: "ok", rows: [] });
  });

  it("設定格式錯誤時回報為失敗", async () => {
    const reports = createTrafficReportUseCases({ sessions: { status: "invalid" }, search: { status: "invalid" } });
    await expect(reports.getSessions({ days: 28 })).resolves.toEqual({ status: "failed", code: "INVALID_CONFIG" });
  });
});
