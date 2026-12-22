/**
 * build 後檢查 ISR 契約（ADR-0008）：依賴資料庫的公開頁不可在 build 預先產生，
 * 可快取的路由必須登記為 ISR。
 *
 * 用法：在 web/ 執行 `node scripts/assert-prerender-manifest.mjs`（需先 `npm run build`）。
 */
import { readFile } from "node:fs/promises";

const manifest = JSON.parse(await readFile(".next/prerender-manifest.json", "utf8"));
const prerendered = Object.keys(manifest.routes);
const incremental = Object.keys(manifest.dynamicRoutes);

const forbidden = prerendered.filter(
  (route) =>
    ["/", "/privacy", "/newsletter/confirm", "/newsletter/manage"].includes(route) ||
    route.startsWith("/blog/") ||
    route.startsWith("/cases/") ||
    route.startsWith("/home/"),
);
const missing = ["/home/[view]", "/blog/[slug]", "/cases/[slug]", "/category/[category]", "/tag/[tag]"].filter(
  (route) => !incremental.includes(route),
);

if (forbidden.length || missing.length) {
  if (forbidden.length) console.error(`不應在 build 預先產生的路由：${forbidden.join(", ")}`);
  if (missing.length) console.error(`缺少 ISR 登記的路由：${missing.join(", ")}`);
  process.exit(1);
}
console.log("prerender manifest 符合 ISR 契約");
