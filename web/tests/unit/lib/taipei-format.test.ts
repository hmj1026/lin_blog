import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatTaipeiDate, formatTaipeiDateTime } from "@/lib/format";

describe("台北時間格式", () => {
  beforeEach(() => vi.stubEnv("TZ", "America/New_York"));
  afterEach(() => vi.unstubAllEnvs());

  it("不受伺服器時區影響，跨日以台北為準", () => {
    const instant = new Date("2026-12-24T16:00:05.000Z");

    expect(formatTaipeiDateTime(instant)).toBe("2026-12-25 00:00:05");
    expect(formatTaipeiDate(instant)).toBe("2026-12-25");
  });
});
