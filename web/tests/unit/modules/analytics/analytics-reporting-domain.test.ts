import { describe, expect, it } from "vitest";

import {
  buildAnalyticsDateRange,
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
