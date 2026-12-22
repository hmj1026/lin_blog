/**
 * 取得訪客 IP，供限流與瀏覽統計共用。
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
