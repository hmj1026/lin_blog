import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  typedRoutes: true,
  // 不讓 `next dev` 自動改寫 AGENTS.md：代理規範由本專案自行維護
  agentRules: false,
  // 開發指示器固定在視窗左下角，會隨捲動位置進入 E2E 的截圖範圍；只在 E2E 隱藏
  ...(process.env.E2E_HIDE_DEV_INDICATOR === "1" ? { devIndicators: false } : {}),
  // 明確指定 workspace root 為 web/ 目錄本身，避免多 lockfile（例如
  // /home/paul/package-lock.json）造成 Next.js 誤判 root，並確保與 Docker
  // build（context: ./web，容器內僅有單一 lockfile）推斷出的 root 一致，
  // 讓 .next/standalone 輸出結構在本機與容器內相同。
  outputFileTracingRoot: __dirname,
  images: {
    // 只放行站方 CDN：萬用網域會讓任何人用本站的圖片最佳化端點抓取外部檔案。
    // 其他網域的圖片請先上傳到媒體庫；文章內文的 <img> 不經此端點，不受影響。
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.linstar.win",
      },
    ],
  },
  // 公開頁 ISR（ADR-0008）。`/` 指到帶動態區段的內部路由，build 時才不會預先產生
  async rewrites() {
    return {
      beforeFiles: [{ source: "/", destination: "/home/index" }],
      afterFiles: [],
      fallback: [],
    };
  },
  // 每一頁都會先等這個檔案；短暫快取，避免換頁時重複確認
  async headers() {
    return [{ source: "/theme-init.js", headers: [{ key: "Cache-Control", value: "public, max-age=3600, stale-while-revalidate=86400" }] }];
  },
  // 超過 300 秒的快取項目阻塞式重新產生，不再送舊內容
  expireTime: 300,
  // 優化 barrel imports，減少 bundle size 和加速 dev/build
  // https://vercel.com/blog/how-we-optimized-package-imports-in-next-js
  experimental: {
    // ISR 快取只留在行程記憶體：任意網址的 404 也會被快取，寫磁碟可能塞滿與 Postgres 共用的磁碟
    isrFlushToDisk: false,
    agentUpgrade: false,
    // 裁切上傳會同時送出裁切結果（10MB 內）與原圖（20MB 內，見 MAX_SOURCE_SIZE_MB）；超過此上限的內容會被截斷。與 Nginx 的 32M 一致
    proxyClientMaxBodySize: '32mb',
    optimizePackageImports: ['lucide-react'],
  },
};

export default nextConfig;
