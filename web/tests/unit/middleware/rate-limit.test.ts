import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

vi.mock("@/env.auth", () => ({ authEnv: { NEXTAUTH_SECRET: "test" } }));

const LIMIT = 100;
const WINDOW_MS = 5 * 60 * 1000;

/** 送出一次請求並回傳狀態碼。 */
async function send(path: string, headers: Record<string, string>): Promise<number> {
  return (await proxy(new NextRequest(`http://localhost${path}`, { headers }))).status;
}

/** 用完額度；每次請求的內容由呼叫端決定。 */
async function exhaust(request: (index: number) => Promise<number>) {
  for (let index = 0; index < LIMIT; index++) expect(await request(index)).toBe(200);
}

// 計數由整個 process 共用，因此每個測試使用不同的訪客 IP
describe("API 限流", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("同一訪客超過額度後回 429", async () => {
    const headers = { "x-real-ip": "203.0.113.1" };
    await exhaust(() => send("/api/posts", headers));

    expect(await send("/api/posts", headers)).toBe(429);
  });

  it("每次改變自填的 X-Forwarded-For，仍算在同一個訪客", async () => {
    const request = (index: number) =>
      send("/api/auth/callback/credentials", {
        "x-real-ip": "203.0.113.2",
        "x-forwarded-for": `198.51.100.${index}, 203.0.113.2`,
      });
    await exhaust(request);

    expect(await request(LIMIT)).toBe(429);
  });

  it("沒有 X-Real-IP 時，以代理附加在最後的位址計算", async () => {
    const request = (index: number) =>
      send("/api/posts", { "x-forwarded-for": `198.51.100.${index}, 203.0.113.3` });
    await exhaust(request);

    expect(await request(LIMIT)).toBe(429);
  });

  it("不同訪客的額度互不影響", async () => {
    await exhaust(() => send("/api/posts", { "x-real-ip": "203.0.113.4" }));

    expect(await send("/api/posts", { "x-real-ip": "203.0.113.5" })).toBe(200);
  });

  it("在同一個 IPv6 /64 網段內更換位址，仍算在同一個訪客", async () => {
    const request = (index: number) => send("/api/posts", { "x-real-ip": `2001:db8:0:1::${index.toString(16)}` });
    await exhaust(request);

    expect(await request(LIMIT)).toBe(429);
    expect(await send("/api/posts", { "x-real-ip": "2001:db8:0:2::1" })).toBe(200);
  });

  it("同一路由的不同 id 共用額度，其他路由不受影響", async () => {
    const headers = { "x-real-ip": "203.0.113.6" };
    const ids = ["1", "2", "clv0abcd1234abcd5678efgh9"];
    await exhaust((index) => send(`/api/posts/${ids[index % ids.length]}`, headers));

    expect(await send("/api/posts/999999", headers)).toBe(429);
    expect(await send("/api/comments/1", headers)).toBe(200);
  });

  it("超過時間視窗後恢復額度", async () => {
    vi.useFakeTimers();
    const headers = { "x-real-ip": "203.0.113.7" };
    await exhaust(() => send("/api/posts", headers));
    expect(await send("/api/posts", headers)).toBe(429);

    vi.setSystemTime(Date.now() + WINDOW_MS + 1);

    expect(await send("/api/posts", headers)).toBe(200);
  });
});
