/**
 * 取得訪客 IP，供瀏覽統計使用；限流請用 `getRateLimitSource`。
 *
 * 只採信反向代理寫入的值：nginx 每次都會覆寫 `X-Real-IP`；沒有時取 `X-Forwarded-For`
 * 的最後一段，也就是最靠近本站的代理附加的位址。前面各段可由訪客自填，不可採信。
 * 正式站的來源設定見 `nginx/conf.d/client-ip.conf`。
 *
 * @returns 訪客 IP；沒有經過代理時為 `"unknown"`
 */
export function getClientIp(headers: Headers): string {
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const lastForwarded = headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((segment) => segment.trim())
    .filter(Boolean)
    .pop();
  return lastForwarded ?? "unknown";
}

/**
 * 取得限流用的訪客來源。
 *
 * IPv6 用戶通常拿到整個 /64 網段，可任意更換位址，因此以網段計算；IPv4 以完整位址計算。
 */
export function getRateLimitSource(headers: Headers): string {
  const ip = getClientIp(headers);
  if (!ip.includes(":")) return ip;

  // URL 會把 IPv6 統一成小寫、去除補零的寫法，內嵌的 IPv4 也轉成十六進位
  const url = `http://[${ip}]`;
  if (!URL.canParse(url)) return ip;
  const normalized = new URL(url).hostname.slice(1, -1);
  const [head, tail] = normalized.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];

  if (groups.slice(0, 5).every((group) => group === "0") && groups[5] === "ffff") {
    const [high, low] = groups.slice(6).map((group) => parseInt(group, 16));
    return [high >> 8, high & 255, low >> 8, low & 255].join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}
