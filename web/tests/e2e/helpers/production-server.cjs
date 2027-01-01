/**
 * 代替正式站的 nginx 寫入 `X-Real-IP`，並擋下寄信；只透過 Playwright 測試 webServer 的 NODE_OPTIONS 載入。
 *
 * 所有測試共用一個伺服器與位址，前面的測試會用完後面的 API 額度。正式建置不能關閉限流，
 * 因此讓每個 API 請求像是來自不同訪客。瀏覽統計以 IP 辨識重複訪客，維持原樣。
 */
const http = require("node:http");

const emit = http.Server.prototype.emit;
let visitor = 0;

// 正式建置沒有寄信替身；測試若意外觸發寄信就直接失敗，不連到外部服務
const originalFetch = globalThis.fetch;
globalThis.fetch = async function blockExternalMail(input, init) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (new URL(url, "http://localhost").hostname === "api.resend.com") throw new Error("E2E 正式建置不可寄信；請為案例加上 DEV_SERVER 標籤");
  return originalFetch(input, init);
};

http.Server.prototype.emit = function emitWithVisitorIp(event, request, ...rest) {
  if (event === "request" && request.url.startsWith("/api/") && !request.url.startsWith("/api/analytics/") && !request.headers["x-real-ip"]) {
    visitor += 1;
    request.headers["x-real-ip"] = `10.${(visitor >> 16) & 255}.${(visitor >> 8) & 255}.${visitor & 255}`;
  }
  return emit.call(this, event, request, ...rest);
};
