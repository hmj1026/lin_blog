import { describe, expect, it } from "vitest";
import { getRateLimitSource } from "@/lib/client-ip";

/** 以 nginx 寫入的 X-Real-IP 取得限流來源。 */
const source = (ip: string) => getRateLimitSource(new Headers({ "x-real-ip": ip }));

describe("getRateLimitSource", () => {
  it.each([
    ["縮寫位置不同", "2001:db8:1:2::1", "2001:db8:1:2:ffff:ffff:ffff:ffff"],
    ["大小寫與補零不同", "2001:0DB8:0001:0002:0:0:0:9", "2001:db8:1:2::9"],
    ["縮寫落在網段內", "2001:db8::1", "2001:db8:0:0:5::"],
  ])("同一個 IPv6 /64 網段視為同一來源（%s）", (_name, a, b) => {
    expect(source(a)).toBe(source(b));
  });

  it("不同的 IPv6 /64 網段視為不同來源", () => {
    expect(source("2001:db8:1:2::1")).not.toBe(source("2001:db8:1:3::1"));
  });

  it("IPv4 以完整位址計算", () => {
    expect(source("203.0.113.1")).toBe("203.0.113.1");
    expect(source("203.0.113.1")).not.toBe(source("203.0.113.2"));
  });

  it("以 IPv6 表示的 IPv4 位址各自計算，不會全部併成一個網段", () => {
    expect(source("::ffff:203.0.113.1")).toBe("203.0.113.1");
    expect(source("::ffff:cb00:7102")).toBe("203.0.113.2");
  });

  it("無法解析的內容照原值使用，不會中斷請求", () => {
    expect(source("not:an:ip")).toBe("not:an:ip");
    expect(getRateLimitSource(new Headers({ "x-forwarded-for": "1.2.3.4," }))).toBe("1.2.3.4");
    expect(getRateLimitSource(new Headers())).toBe("unknown");
  });
});
