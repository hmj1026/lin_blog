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
  // 優化 barrel imports，減少 bundle size 和加速 dev/build
  // https://vercel.com/blog/how-we-optimized-package-imports-in-next-js
  experimental: {
    agentUpgrade: false,
    optimizePackageImports: ['lucide-react'],
  },
};

export default nextConfig;
