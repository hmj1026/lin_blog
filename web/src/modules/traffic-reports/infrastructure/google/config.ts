import { createPrivateKey } from "crypto";
import { z } from "zod";
import { logger } from "@/lib/logger";

export type ServiceAccount = { clientEmail: string; privateKey: string };

type Unavailable = { status: "unconfigured"; missing: string[] } | { status: "invalid" };
export type GoogleConnection = {
  ga4: { status: "ready"; account: ServiceAccount; propertyId: string } | Unavailable;
  searchConsole: { status: "ready"; account: ServiceAccount; siteUrl: string } | Unavailable;
};

const serviceAccountSchema = z.object({ client_email: z.email(), private_key: z.string().min(1) });

/** 解析 Google Cloud 下載的 JSON 金鑰；格式不符時回傳 null，不寫出內容。 */
function parseServiceAccount(encoded: string): ServiceAccount | null {
  try {
    const parsed = serviceAccountSchema.safeParse(JSON.parse(Buffer.from(encoded, "base64").toString("utf8")));
    if (!parsed.success) return null;
    createPrivateKey(parsed.data.private_key);
    return { clientEmail: parsed.data.client_email, privateKey: parsed.data.private_key };
  } catch {
    logger.error("traffic_reports.parse_key_failed");
    return null;
  }
}

const isSearchConsoleSite = (value: string) => /^sc-domain:[^\s/]+$/.test(value) || (/^https?:\/\//.test(value) && URL.canParse(value));

/** GA4 與 Search Console 各自判斷；設定有誤只停用對應報表，不影響網站啟動。 */
export function resolveGoogleConnection(input: {
  serviceAccountKey?: string;
  ga4PropertyId?: string;
  searchConsoleSiteUrl?: string;
}): GoogleConnection {
  const key = input.serviceAccountKey?.trim();
  const account = key ? parseServiceAccount(key) : null;

  function resolve<Target>(name: string, value: string | undefined, isValid: (value: string) => boolean, target: (value: string) => Target) {
    const trimmed = value?.trim();
    if (!key || !trimmed) {
      return { status: "unconfigured" as const, missing: [...(key ? [] : ["GOOGLE_SERVICE_ACCOUNT_KEY_BASE64"]), ...(trimmed ? [] : [name])] };
    }
    if (!account || !isValid(trimmed)) return { status: "invalid" as const };
    return { status: "ready" as const, account, ...target(trimmed) };
  }

  return {
    ga4: resolve("GA4_PROPERTY_ID", input.ga4PropertyId, (value) => /^\d+$/.test(value), (propertyId) => ({ propertyId })),
    searchConsole: resolve("SEARCH_CONSOLE_SITE_URL", input.searchConsoleSiteUrl, isSearchConsoleSite, (siteUrl) => ({ siteUrl })),
  };
}
