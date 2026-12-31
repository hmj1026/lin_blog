import { describe, expect, it } from "vitest";

import {
  buildAnalyticsDateRange,
  listTaipeiDays,
  maskIpAddress,
} from "@/modules/analytics/domain/reporting";

describe("analytics reporting domain", () => {
  it("builds exact Asia/Taipei calendar ranges across UTC midnight", () => {
    const range = buildAnalyticsDateRange({
      days: 7,
      now: new Date("2026-07-18T16:30:00.000Z"),
    });

    expect(range.since).toEqual(new Date("2026-07-12T16:00:00.000Z"));
    expect(range.until).toEqual(new Date("2026-07-19T16:00:00.000Z"));
    expect(range.previousSince).toEqual(new Date("2026-07-05T16:00:00.000Z"));
    expect(range.previousUntil).toEqual(range.since);
  });

  it("clamps the reporting period to 1–90 days", () => {
    expect(buildAnalyticsDateRange({ days: 999, now: new Date("2026-07-18T00:00:00Z") }).days).toBe(90);
    expect(buildAnalyticsDateRange({ days: 0, now: new Date("2026-07-18T00:00:00Z") }).days).toBe(1);
  });

  it("依台北日界線列出期間內的每一天，頭尾都包含", () => {
    // 台北時間 7/18 00:30 至 7/20 00:00
    expect(listTaipeiDays(new Date("2026-07-17T16:30:00.000Z"), new Date("2026-07-19T16:00:00.000Z"), 90))
      .toEqual({ days: ["2026-07-18", "2026-07-19", "2026-07-20"], truncated: false });
  });

  it("超過上限時只留最後幾天；起點晚於終點時沒有日期", () => {
    const until = new Date("2026-07-18T00:00:00.000Z");
    expect(listTaipeiDays(new Date("0001-01-01T00:00:00.000Z"), until, 2)).toEqual({ days: ["2026-07-17", "2026-07-18"], truncated: true });
    expect(listTaipeiDays(new Date("2026-07-20T00:00:00.000Z"), until, 2)).toEqual({ days: [], truncated: false });
  });

  it("masks IPv4 and IPv6 identifiers by default", () => {
    expect(maskIpAddress("192.168.12.34")).toBe("192.168.12.xxx");
    expect(maskIpAddress("2001:db8:abcd:0012::1")).toBe("2001:db8:abcd:xxxx");
  });

  it("does not leak the IPv6 interface identifier across :: zero-compression (C6)", () => {
    // 2001:db8::1 的 ::1 為介面識別碼，須遮蔽；不得因 filter(Boolean) 收合空群組而外洩為 2001:db8:1:xxxx。
    expect(maskIpAddress("2001:db8::1")).toBe("2001:db8:xxxx");
    // 早於第 3 段出現 :: 時，跨越壓縮邊界的低位段一律遮蔽。
    expect(maskIpAddress("2001::1")).not.toContain(":1:");
    // IPv4 行為維持不變。
    expect(maskIpAddress("10.0.0.99")).toBe("10.0.0.xxx");
  });
});
