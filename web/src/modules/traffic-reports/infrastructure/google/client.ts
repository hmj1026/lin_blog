import { sign } from "crypto";
import { z } from "zod";
import { TrafficReportError, type ReportFailureCode } from "../../domain/report";
import type { ServiceAccount } from "./config";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPES = "https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/webmasters.readonly";
const TIMEOUT_MS = 15_000;
const TOKEN_LIFETIME_SECONDS = 3600;
/** 提前更新，避免請求途中到期。 */
const TOKEN_REFRESH_MARGIN_MS = 60_000;

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() });
const reasons = z.array(z.object({ reason: z.string().optional() })).default([]);
/** GA4 的原因在 details，Search Console 在 errors。 */
const errorSchema = z.object({ error: z.object({ details: reasons, errors: reasons }) });
const FORBIDDEN_REASONS: Record<string, ReportFailureCode> = {
  SERVICE_DISABLED: "API_DISABLED",
  accessNotConfigured: "API_DISABLED",
  quotaExceeded: "RATE_LIMITED",
  rateLimitExceeded: "RATE_LIMITED",
  userRateLimitExceeded: "RATE_LIMITED",
};

export type GoogleClient = { post(url: string, body: unknown): Promise<unknown> };

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

function createAssertion(account: ServiceAccount, now: Date): string {
  const issuedAt = Math.floor(now.getTime() / 1000);
  const payload = `${base64url({ alg: "RS256", typ: "JWT" })}.${base64url({
    iss: account.clientEmail,
    scope: SCOPES,
    aud: TOKEN_URL,
    iat: issuedAt,
    exp: issuedAt + TOKEN_LIFETIME_SECONDS,
  })}`;
  return `${payload}.${sign("RSA-SHA256", Buffer.from(payload), account.privateKey).toString("base64url")}`;
}

/** 依 HTTP 狀態轉成固定代碼；404 代表帳戶看不到該資源。 */
async function failureCode(response: Response): Promise<ReportFailureCode> {
  if (response.status === 403) {
    const body = errorSchema.safeParse(await response.json().catch(() => null));
    const found = body.success ? [...body.data.error.details, ...body.data.error.errors] : [];
    return found.map(({ reason }) => FORBIDDEN_REASONS[reason ?? ""]).find(Boolean) ?? "PERMISSION";
  }
  if (response.status === 401) return "AUTHENTICATION";
  if (response.status === 404) return "PERMISSION";
  if (response.status === 429) return "RATE_LIMITED";
  return response.status < 500 ? "INVALID_REQUEST" : "UNAVAILABLE";
}

/** 以服務帳戶呼叫 Google REST API（唯讀範圍），失敗一律拋出 TrafficReportError。 */
export function createGoogleClient(
  account: ServiceAccount,
  options: { fetch?: typeof globalThis.fetch; now?: () => Date } = {}
): GoogleClient {
  const now = options.now ?? (() => new Date());
  let token: { value: Promise<string>; expiresAt: number } | null = null;

  async function send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await (options.fetch ?? globalThis.fetch)(url, { ...init, method: "POST", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new TrafficReportError("UNAVAILABLE");
    }
  }

  async function requestToken(): Promise<string> {
    const response = await send(TOKEN_URL, {
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: createAssertion(account, now()) }),
    });
    if (!response.ok) {
      const code = await failureCode(response);
      throw new TrafficReportError(code === "UNAVAILABLE" || code === "RATE_LIMITED" ? code : "AUTHENTICATION");
    }
    const parsed = tokenSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new TrafficReportError("INVALID_RESPONSE");
    if (token) token.expiresAt = now().getTime() + parsed.data.expires_in * 1000 - TOKEN_REFRESH_MARGIN_MS;
    return parsed.data.access_token;
  }

  async function accessToken(): Promise<string> {
    if (token && token.expiresAt > now().getTime()) return token.value;
    const current = { value: Promise.resolve(""), expiresAt: Infinity };
    token = current;
    current.value = requestToken();
    try {
      return await current.value;
    } catch (error) {
      if (token === current) token = null;
      throw error;
    }
  }

  return {
    async post(url, body) {
      const authorization = `Bearer ${await accessToken()}`;
      const response = await send(url, {
        headers: { Authorization: authorization, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new TrafficReportError(await failureCode(response));
      // 內容傳到一半中斷或逾時屬於連線問題，與格式錯誤分開
      const text = await response.text().catch(() => {
        throw new TrafficReportError("UNAVAILABLE");
      });
      try {
        return JSON.parse(text);
      } catch {
        throw new TrafficReportError("INVALID_RESPONSE");
      }
    },
  };
}
