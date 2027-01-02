import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DRAFT_PAGES } from "@/modules/page-drafts/client";
import { proxy } from "@/proxy";

vi.mock("@/env.auth", () => ({ authEnv: { NEXTAUTH_SECRET: "test" } }));

const LIMIT = 100;
const WINDOW_MS = 5 * 60 * 1000;
// 每個路徑變形用不同的訪客
let variant = 0;

/** 送出一次請求並回傳狀態碼。 */
async function send(path: string, headers: Record<string, string>, method = "GET"): Promise<number> {
  return (await proxy(new NextRequest(`http://localhost${path}`, { headers, method }))).status;
}

/** 用完額度；每次請求的內容由呼叫端決定。 */
async function exhaust(request: (index: number) => Promise<number>) {
  for (let index = 0; index < LIMIT; index++) expect(await request(index)).toBe(200);
}

// 計數由整個 process 共用，因此每個測試使用不同的訪客 IP
describe("請求大小", () => {
  const size = (path: string, bytes: number) =>
    send(path, { "content-length": String(bytes), "x-real-ip": "203.0.113.99" }, "POST");

  it("只有上傳端點可超過 10MB", async () => {
    const limit = 10 * 1024 * 1024;
    expect(await size("/api/analytics/views", limit)).toBe(200);
    expect(await size("/api/analytics/views", limit + 1)).toBe(413);
    expect(await size("/api/uploads", limit + 1)).toBe(200);
  });
});

describe("API 限流", () => {
  it("輪流使用不同編碼請求同一篇文章，合計超過額度後回 429", async () => {
    const headers = { "x-real-ip": "203.0.113.11" };
    const paths = ["/api/posts/123", "/api/%70osts/123", "/api/posts/%3123"];
    await exhaust((index) => send(paths[index % paths.length], headers));
    expect(await send("/api/posts/%31%32%33", headers)).toBe(429);
  });

  it("編碼過的草稿 PUT 共用一般額度", async () => {
    const headers = { "x-real-ip": "203.0.113.12" };
    await exhaust(() => send("/api/posts/123/draft", headers));
    expect(await send("/api/posts/%3123/draft", headers, "PUT")).toBe(429);
    expect(await send("/api/%70osts/123/draft", headers, "PUT")).toBe(429);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("同一訪客超過額度後回 429", async () => {
    const headers = { "x-real-ip": "203.0.113.1" };
    await exhaust(() => send("/api/posts", headers));

    expect(await send("/api/posts", headers)).toBe(429);
  });

  it.each([
    ["E2E 伺服器不限流", "development", 200],
    ["正式環境忽略 E2E 旗標", "production", 429],
  ])("%s", async (_name, env, expected) => {
    vi.stubEnv("NODE_ENV", env);
    vi.stubEnv("E2E_DISABLE_API_RATE_LIMIT", "1");
    const headers = { "x-real-ip": `e2e-${env}` };
    await exhaust(() => send("/api/posts", headers));

    expect(await send("/api/posts", headers)).toBe(expected);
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

  it.each([
    ...DRAFT_PAGES.map((page) => [`/api/page-drafts/${page}`, `autosave-${page}`]),
    ["/api/posts/clv0abcd1234abcd5678efgh9/draft", "203.0.113.10"],
    ["/api/tools/clv0abcd1234abcd5678efgh9/draft", "203.0.113.20"],
  ])("%s 的自動儲存有獨立的 300 次額度", async (path, ip) => {
    const headers = { "x-real-ip": ip };
    // 其他方法先用完一般額度，不影響自動儲存；反之亦然
    await exhaust(() => send(path, headers));
    expect(await send(path, headers)).toBe(429);

    for (let index = 0; index < 300; index++) expect(await send(path, headers, "PUT")).toBe(200);
    expect(await send(path, headers, "PUT")).toBe(429);
    expect(await send(path, headers, "DELETE")).toBe(429);
    expect(await send("/api/posts", headers, "PUT")).toBe(200);
  });

  it.each(["/api/page-drafts/homepage/publish", "/api/page-drafts/contact", "/api/posts/1", "/api/posts/1/draft/publish"])("%s 的 PUT 仍是一般額度", async (path) => {
    const headers = { "x-real-ip": `198.51.100.${path.length}` };
    await exhaust(() => send(path, headers, "PUT"));
    expect(await send(path, headers, "PUT")).toBe(429);
  });

  describe("媒體檔案讀取", () => {
    const FILE_LIMIT = 1000;
    const ids = ["clv0abcd1234abcd5678efgh9", "abc", "1", "a_b-c"];

    it("GET 與 HEAD 所有檔案共用每來源 1000 次，與其他 API 分開計算", async () => {
      const headers = { "x-real-ip": "192.0.2.1" };
      await exhaust(() => send("/api/posts", headers));

      for (let index = 0; index < FILE_LIMIT; index++) {
        expect(await send(`/api/files/${ids[index % ids.length]}${index % 3 ? "?w=480" : ""}`, headers, index % 2 ? "HEAD" : "GET")).toBe(200);
      }

      expect(await send("/api/files/another", headers)).toBe(429);
      expect(await send("/api/files/another", headers, "HEAD")).toBe(429);
      expect(await send("/api/files/another", { "x-real-ip": "192.0.2.2" })).toBe(200);
    });

    it("讀檔不消耗一般額度與草稿自動儲存額度", async () => {
      const headers = { "x-real-ip": "192.0.2.3" };
      for (let index = 0; index < 400; index++) await send("/api/files/abc", headers);

      await exhaust(() => send("/api/posts", headers));
      expect(await send("/api/posts", headers)).toBe(429);
      for (let index = 0; index < 300; index++) expect(await send("/api/page-drafts/about", headers, "PUT")).toBe(200);
      expect(await send("/api/page-drafts/about", headers, "PUT")).toBe(429);
    });

    it.each([
      ["/api/files", "GET"],
      ["/api/files%2Fabc", "GET"],
      ["/api/Files/abc", "GET"],
      ["/api/filesx/abc", "GET"],
      ["/api/posts/api/files/abc", "GET"],
      ["/api/files/abc", "POST"],
      ["/api/files/abc", "PUT"],
      ["/api/files/abc", "DELETE"],
    ])("%s 的 %s 仍是一般額度", async (path, method) => {
      const headers = { "x-real-ip": `192.0.2.${10 + variant++}` };
      await exhaust(() => send(path, headers, method));

      expect(await send(path, headers, method)).toBe(429);
    });

    it("編碼或其他寫法的檔案網址也算在同一個讀檔額度", async () => {
      const headers = { "x-real-ip": "192.0.2.5" };
      const paths = ["/api/files/%61bc", "/api/files/a%62c", "/api/files/abc/", "/api/files/abc/extra", "/api/files/a.b", "/api/files/..%2Fposts", "/api/files/abc"];
      for (let index = 0; index < FILE_LIMIT; index++) expect(await send(paths[index % paths.length], headers)).toBe(200);

      for (const path of [...paths, "/api/files/%61%62c"]) expect(await send(path, headers), path).toBe(429);
      expect(await send("/api/posts", headers)).toBe(200);
    });

    it("以 .. 繞到其他 API 時算在該 API 的額度", async () => {
      const headers = { "x-real-ip": "192.0.2.4" };
      await exhaust(() => send("/api/files/%2e%2e/posts", headers));

      expect(await send("/api/posts", headers)).toBe(429);
    });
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
