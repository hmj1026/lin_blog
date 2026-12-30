import { generateKeyPairSync, verify } from "crypto";
import { describe, expect, it, vi } from "vitest";
import { resolveGoogleConnection } from "@/modules/traffic-reports/infrastructure/google/config";
import { createGoogleClient } from "@/modules/traffic-reports/infrastructure/google/client";
import { createGa4SessionSource } from "@/modules/traffic-reports/infrastructure/google/ga4";
import { createSearchConsoleSource } from "@/modules/traffic-reports/infrastructure/google/search-console";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const ACCOUNT = { clientEmail: "reader@example.iam.gserviceaccount.com", privateKey };
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64");
const KEY = encode({ client_email: ACCOUNT.clientEmail, private_key: privateKey });
const PERIOD = { startDate: "2026-12-02", endDate: "2026-12-29" };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const token = () => json({ access_token: "token-1", expires_in: 3600 });

/** 第一次呼叫換取權杖，其後依序回傳 API 結果。 */
function clientWith(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(token());
  for (const response of responses) fetch.mockResolvedValueOnce(response);
  return { fetch, client: createGoogleClient(ACCOUNT, { fetch }) };
}
const sentBody = (fetch: ReturnType<typeof clientWith>["fetch"], call: number) => JSON.parse(String(fetch.mock.calls[call][1]?.body));

describe("Google 連線設定", () => {
  it("GA4 與 Search Console 各自判斷缺少的設定", () => {
    expect(resolveGoogleConnection({ serviceAccountKey: KEY, ga4PropertyId: "123456" })).toEqual({
      ga4: { status: "ready", account: ACCOUNT, propertyId: "123456" },
      searchConsole: { status: "unconfigured", missing: ["SEARCH_CONSOLE_SITE_URL"] },
    });
  });

  it("只有空白等同未設定，並列出每個缺少的變數", () => {
    const connection = resolveGoogleConnection({ serviceAccountKey: " ", ga4PropertyId: "" });
    expect(connection.ga4).toEqual({ status: "unconfigured", missing: ["GOOGLE_SERVICE_ACCOUNT_KEY_BASE64", "GA4_PROPERTY_ID"] });
  });

  it.each([
    ["評估 ID 誤填為資源編號", { serviceAccountKey: KEY, ga4PropertyId: "G-ABC123" }],
    ["金鑰不是 JSON", { serviceAccountKey: "not-a-key", ga4PropertyId: "123456" }],
    ["金鑰缺少私鑰", { serviceAccountKey: encode({ client_email: "a@example.com" }), ga4PropertyId: "123456" }],
    ["私鑰無法解析", { serviceAccountKey: encode({ client_email: "a@example.com", private_key: "broken" }), ga4PropertyId: "123456" }],
  ])("%s時回報設定錯誤而不拋出", (_name, input) => {
    expect(resolveGoogleConnection(input).ga4).toEqual({ status: "invalid" });
  });

  it.each(["https://blog.example.com/", "sc-domain:example.com"])("接受 Search Console 資源 %s", (siteUrl) => {
    expect(resolveGoogleConnection({ serviceAccountKey: KEY, searchConsoleSiteUrl: siteUrl }).searchConsole).toMatchObject({ status: "ready", siteUrl });
  });

  it("Search Console 資源格式不符時回報設定錯誤", () => {
    expect(resolveGoogleConnection({ serviceAccountKey: KEY, searchConsoleSiteUrl: "example.com" }).searchConsole).toEqual({ status: "invalid" });
  });
});

describe("Google 授權", () => {
  it("以服務帳戶簽章換取唯讀權杖", async () => {
    const { fetch, client } = clientWith(json({}));
    await client.post("https://example.com/report", {});

    const [url, init] = fetch.mock.calls[0];
    const assertion = new URLSearchParams(String(init?.body)).get("assertion")!;
    const [header, claims, signature] = assertion.split(".");
    expect(url).toBe("https://oauth2.googleapis.com/token");
    expect(verify("RSA-SHA256", Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, "base64url"))).toBe(true);
    expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject({
      iss: ACCOUNT.clientEmail,
      aud: "https://oauth2.googleapis.com/token",
      scope: "https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/webmasters.readonly",
    });
    expect(fetch.mock.calls[1][1]?.headers).toMatchObject({ Authorization: "Bearer token-1" });
  });

  it("權杖到期前重複使用，到期後重新取得", async () => {
    let now = Date.parse("2026-12-30T00:00:00Z");
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (url) => String(url).includes("oauth2") ? token() : json({}));
    const client = createGoogleClient(ACCOUNT, { fetch, now: () => new Date(now) });
    const tokenCalls = () => fetch.mock.calls.filter(([url]) => String(url).includes("oauth2")).length;

    await Promise.all([client.post("https://example.com/a", {}), client.post("https://example.com/b", {})]);
    expect(tokenCalls()).toBe(1);
    now += 60 * 60 * 1000;
    await client.post("https://example.com/c", {});
    expect(tokenCalls()).toBe(2);
  });

  it("換取權杖失敗後，下一次會重試", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({ error: "invalid_grant" }, 400))
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ ok: true }));
    const client = createGoogleClient(ACCOUNT, { fetch });
    await expect(client.post("https://example.com/a", {})).rejects.toMatchObject({ code: "AUTHENTICATION" });
    await expect(client.post("https://example.com/a", {})).resolves.toEqual({ ok: true });
  });

  it.each([
    [400, "INVALID_REQUEST"], [401, "AUTHENTICATION"], [403, "PERMISSION"], [404, "PERMISSION"], [429, "RATE_LIMITED"], [500, "UNAVAILABLE"],
  ])("HTTP %s 轉為 %s，且不帶出 Google 的原文", async (status, code) => {
    const { client } = clientWith(json({ error: { message: "private detail" } }, status));
    const error = await client.post("https://example.com/a", {}).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ code });
    expect(String(error)).not.toContain("private detail");
  });

  it("尚未啟用 API 時與權限不足分開回報", async () => {
    const { client } = clientWith(json({ error: { details: [{ reason: "SERVICE_DISABLED" }] } }, 403));
    await expect(client.post("https://example.com/a", {})).rejects.toMatchObject({ code: "API_DISABLED" });
  });

  it.each([
    ["quotaExceeded", "RATE_LIMITED"], ["userRateLimitExceeded", "RATE_LIMITED"], ["accessNotConfigured", "API_DISABLED"], ["forbidden", "PERMISSION"],
  ])("Search Console 的 403 原因 %s 轉為 %s", async (reason, code) => {
    const { client } = clientWith(json({ error: { errors: [{ domain: "global", reason }] } }, 403));
    await expect(client.post("https://example.com/a", {})).rejects.toMatchObject({ code });
  });

  it("內容讀到一半中斷與內容不是 JSON 分開回報", async () => {
    const interrupted = new Response(new ReadableStream({ start: (controller) => controller.error(new Error("aborted")) }));
    const { client } = clientWith(interrupted, new Response("<html>"));
    await expect(client.post("https://example.com/a", {})).rejects.toMatchObject({ code: "UNAVAILABLE" });
    await expect(client.post("https://example.com/a", {})).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  it("連線中斷視為暫時無法使用", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error("socket"));
    await expect(createGoogleClient(ACCOUNT, { fetch }).post("https://example.com/a", {})).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });
});

describe("GA4 工作階段明細", () => {
  const row = {
    dimensionValues: ["20261229", "/blog/smp", "Organic Search", "google / organic", "mobile"].map((value) => ({ value })),
    metricValues: ["12", "8", "340.5", "1"].map((value) => ({ value })),
  };

  it("以單一查詢取得可加總的明細", async () => {
    const { fetch, client } = clientWith(json({ rows: [row], rowCount: 1 }));
    await expect(createGa4SessionSource(client, "123456").readSessions(PERIOD)).resolves.toEqual([{
      date: "2026-12-29", landingPage: "/blog/smp", channel: "Organic Search", sourceMedium: "google / organic", device: "mobile",
      sessions: 12, engagedSessions: 8, engagementSeconds: 340.5, keyEvents: 1,
    }]);
    expect(fetch.mock.calls[1][0]).toBe("https://analyticsdata.googleapis.com/v1beta/properties/123456:runReport");
    expect(sentBody(fetch, 1)).toMatchObject({ dateRanges: [PERIOD], limit: "250000" });
  });

  it("沒有資料時為空清單", async () => {
    const { client } = clientWith(json({ kind: "analyticsData#runReport" }));
    await expect(createGa4SessionSource(client, "123456").readSessions(PERIOD)).resolves.toEqual([]);
  });

  it.each([
    ["格式不符", { rows: [{ dimensionValues: [], metricValues: [] }], rowCount: 1 }],
    ["數值無法解析", { rows: [{ ...row, metricValues: ["x", "1", "1", "1"].map((value) => ({ value })) }], rowCount: 1 }],
    ["資料未完整回傳", { rows: [row], rowCount: 2 }],
  ])("%s時視為失敗，不回傳錯誤的數字", async (_name, body) => {
    const { client } = clientWith(json(body));
    await expect(createGa4SessionSource(client, "123456").readSessions(PERIOD)).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });
});

describe("Search Console 搜尋成效", () => {
  const metrics = { clicks: 3, impressions: 90, ctr: 0.033, position: 6.8 };

  it("依網頁彙總", async () => {
    const { fetch, client } = clientWith(json({ rows: [{ keys: ["https://example.com/blog/smp"], ...metrics }] }));
    await expect(createSearchConsoleSource(client, "sc-domain:example.com").readPages(PERIOD)).resolves.toEqual([
      { page: "https://example.com/blog/smp", clicks: 3, impressions: 90, position: 6.8 },
    ]);
    expect(fetch.mock.calls[1][0]).toBe("https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.com/searchAnalytics/query");
    expect(sentBody(fetch, 1)).toEqual({ ...PERIOD, dimensions: ["page"], rowLimit: 25000 });
  });

  it("只查詢指定網頁的搜尋字詞", async () => {
    const { fetch, client } = clientWith(json({ rows: [{ keys: ["紋髮 費用"], ...metrics }] }));
    const page = "https://example.com/blog/smp";
    await expect(createSearchConsoleSource(client, "https://example.com/").readQueries({ ...PERIOD, page })).resolves.toEqual([
      { query: "紋髮 費用", clicks: 3, impressions: 90, position: 6.8 },
    ]);
    expect(sentBody(fetch, 1)).toMatchObject({
      dimensions: ["query"],
      dimensionFilterGroups: [{ filters: [{ dimension: "page", operator: "equals", expression: page }] }],
    });
  });

  it("沒有資料時為空清單", async () => {
    const { client } = clientWith(json({ responseAggregationType: "byPage" }));
    await expect(createSearchConsoleSource(client, "sc-domain:example.com").readPages(PERIOD)).resolves.toEqual([]);
  });
});
