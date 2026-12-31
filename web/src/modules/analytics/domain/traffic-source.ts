/** 造訪文章時瀏覽器提供的上一頁與網址參數。 */
export type Visit = { referrer: string; search: string };

const DIRECT = "direct";
const INTERNAL = "internal";
/** 沒有記錄來源的舊事件（資料庫為 NULL）在清單中的識別碼。 */
export const UNRECORDED_SOURCE = "unrecorded";
/** 排行以外的來源合併後的識別碼。 */
export const OTHER_SOURCES = "others";
/** 網址參數可任意填寫，不讓它冒充這些來源。 */
const RESERVED = [DIRECT, INTERNAL, UNRECORDED_SOURCE, OTHER_SOURCES];
const SOURCE_MAX_LENGTH = 100;
/** 只接受一般代號：排除 Email、控制字元，以及冒充「站內」等中文名稱的值。 */
const UTM_PATTERN = /^[a-z0-9][a-z0-9._ -]*$/;
const REFERRER_PROTOCOLS = ["https:", "http:", "android-app:"];

/** 已知來源；依序比對，子網域較明確的（如 gemini.google.com）排在前面。結尾為 "." 的主機涵蓋各國網域。 */
const KNOWN_SOURCES: Array<{ key: string; label: string; hosts: string[]; aliases?: string[] }> = [
  { key: "gemini", label: "Gemini", hosts: ["gemini.google.com"] },
  { key: "copilot", label: "Copilot", hosts: ["copilot.microsoft.com"] },
  { key: "chatgpt", label: "ChatGPT", hosts: ["chatgpt.com", "chat.openai.com"], aliases: ["openai"] },
  { key: "perplexity", label: "Perplexity", hosts: ["perplexity.ai"] },
  { key: "claude", label: "Claude", hosts: ["claude.ai"] },
  { key: "google", label: "Google", hosts: ["google.", "com.google.android.googlequicksearchbox"] },
  { key: "bing", label: "Bing", hosts: ["bing.com"] },
  { key: "yahoo", label: "Yahoo", hosts: ["search.yahoo.com"] },
  { key: "duckduckgo", label: "DuckDuckGo", hosts: ["duckduckgo.com"] },
  { key: "baidu", label: "百度", hosts: ["baidu.com"] },
  { key: "facebook", label: "Facebook", hosts: ["facebook.com", "fb.com"], aliases: ["fb"] },
  { key: "instagram", label: "Instagram", hosts: ["instagram.com"], aliases: ["ig"] },
  { key: "threads", label: "Threads", hosts: ["threads.com", "threads.net"] },
  { key: "line", label: "LINE", hosts: ["line.me"] },
  { key: "linkedin", label: "LinkedIn", hosts: ["linkedin.com"] },
  { key: "x", label: "X", hosts: ["x.com", "twitter.com", "t.co"], aliases: ["twitter"] },
  { key: "youtube", label: "YouTube", hosts: ["youtube.com", "youtu.be"] },
];

const LABELS = new Map<string, string>([
  [DIRECT, "直接造訪"], [INTERNAL, "站內"], ["google-ads", "Google 廣告"],
  ...KNOWN_SOURCES.map(({ key, label }) => [key, label] as const),
]);

/** 判斷順序：UTM、廣告或社群的點擊識別碼、上一頁、直接造訪。回傳值直接存入資料庫。 */
export function resolveTrafficSource({ referrer, search }: Visit, internalHosts: string[] = []): string {
  const params = new URLSearchParams(search);
  const fromReferrer = sourceOfReferrer(referrer, internalHosts);
  const utm = params.get("utm_source")?.trim().toLowerCase().slice(0, SOURCE_MAX_LENGTH);
  if (utm && UTM_PATTERN.test(utm) && !RESERVED.includes(utm)) return sourceOfUtm(utm);
  // Instagram 的連結同樣帶 fbclid
  if (params.has("fbclid")) return fromReferrer === "instagram" ? fromReferrer : "facebook";
  if (params.has("gclid")) return "google-ads";
  return fromReferrer;
}

/** 後台顯示的來源名稱；沒有記錄來源的舊事件為 null。 */
export function describeTrafficSource(source: string | null): string {
  if (source === null) return "未記錄來源";
  return LABELS.get(source) ?? source;
}

/** GA4「來源 / 媒介」的顯示名稱，與站內統計使用同一份來源名稱。 */
export function describeGa4Source(sourceMedium: string): string {
  const source = sourceMedium.split(" / ")[0].trim().toLowerCase();
  if (source === "(direct)") return "直接造訪";
  if (source === "" || source.startsWith("(")) return "未知來源";
  return describeTrafficSource(sourceOfUtm(source));
}

/** 只保存主機與路徑；查詢字串、hash 與帳號可能含搜尋字詞或個人資訊。 */
export function stripReferrer(referrer: string): string | null {
  const url = parseReferrer(referrer);
  return url && `${url.protocol}//${url.host}${url.pathname}`;
}

function parseReferrer(referrer: string): URL | null {
  if (!URL.canParse(referrer)) return null;
  const url = new URL(referrer);
  return REFERRER_PROTOCOLS.includes(url.protocol) && url.hostname ? url : null;
}

function sourceOfUtm(value: string): string {
  const known = KNOWN_SOURCES.find(({ key, aliases }) => key === value || aliases?.includes(value))
    ?? KNOWN_SOURCES.find(({ hosts }) => isKnownHost(value, hosts));
  return known?.key ?? value;
}

function sourceOfReferrer(referrer: string, internalHosts: string[]): string {
  const url = parseReferrer(referrer);
  if (!url) return DIRECT;
  const host = normalizeHost(url.hostname);
  if (isKnownHost(host, internalHosts.map(normalizeHost))) return INTERNAL;
  // 公開網站必有網域；單一名稱（如 http://internal/）是內部主機或偽造
  if (!host.includes(".")) return DIRECT;
  return KNOWN_SOURCES.find(({ hosts }) => isKnownHost(host, hosts))?.key ?? host.slice(0, SOURCE_MAX_LENGTH);
}

const normalizeHost = (host: string) => host.toLowerCase().replace(/^www\./, "");

// 常見的二級公用後綴（供 google.co.jp / google.com.tw 之類多段 TLD 的網域邊界判斷）。
const SECOND_LEVEL_PUBLIC_SUFFIXES = new Set(["co", "com", "org", "net", "gov", "edu", "ac", "ne", "or", "go"]);

/**
 * 以真正的網域邊界判斷 hostname 是否屬於已知主機。
 *
 * - 完整網域樣式（如 "bing.com"）：需 host 等於該網域或為其子網域（host 以 ".bing.com" 結尾），
 *   避免 "notbing.com" 之類的部分字串誤判。
 * - 以 "." 結尾的樣式（如 "google."）：代表「註冊網域的 SLD 為 google，涵蓋各國 TLD」，
 *   以 label 邊界比對，讓 "google.com"/"google.co.jp" 命中，而 "notgoogle.com"/"google.evil.example" 不命中。
 */
function isKnownHost(host: string, patterns: string[]): boolean {
  const labels = host.split(".");
  const len = labels.length;
  return patterns.some((pattern) => {
    if (pattern.endsWith(".")) {
      const sld = pattern.slice(0, -1);
      // google.com / www.google.com / google.de → SLD 為倒數第二段。
      if (len >= 2 && labels[len - 2] === sld) return true;
      // google.co.jp / google.com.tw → SLD 為倒數第三段，且倒數第二段為已知二級後綴。
      if (len >= 3 && labels[len - 3] === sld && SECOND_LEVEL_PUBLIC_SUFFIXES.has(labels[len - 2])) return true;
      return false;
    }
    return host === pattern || host.endsWith(`.${pattern}`);
  });
}
