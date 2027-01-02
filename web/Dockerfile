# ===================================================
# Lin Blog - Next.js Production Dockerfile
# ===================================================
# 使用 Debian-based 映像以確保 Prisma OpenSSL 相容性

# 固定完整版本，避免重新建置時無意換版；更新時需同時確認 Node.js 安全公告
FROM node:26.15.1-slim AS base
RUN apt-get update && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*

# ---------------------------------------------------
# 準備固定版本的 pnpm
# ---------------------------------------------------
FROM base AS pnpm-env
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ARG PNPM_VERSION=10.33.0
ARG PNPM_INTEGRITY=sha512-EFaLtKavtYyes2MNqQzJUWQXq+vT+rvmc58K55VyjaFJHp21pUTHatjrdXD1xLs9bGN7LLQb/c20f6gjyGSTGQ==
RUN node --input-type=module -e 'import { createHash } from "node:crypto"; import { writeFileSync } from "node:fs"; const { PNPM_VERSION: version, PNPM_INTEGRITY: expected } = process.env; if (!version || !expected) throw new Error("缺少 pnpm 版本或完整性資訊"); const res = await fetch(`https://registry.npmjs.org/pnpm/-/pnpm-${version}.tgz`); if (!res.ok) throw new Error(`下載 pnpm 失敗：${res.status}`); const data = Buffer.from(await res.arrayBuffer()); if (`sha512-${createHash("sha512").update(data).digest("base64")}` !== expected) throw new Error("pnpm 完整性驗證失敗"); writeFileSync("/tmp/pnpm.tgz", data);' \
    && npm install -g --ignore-scripts /tmp/pnpm.tgz && rm -f /tmp/pnpm.tgz

# ---------------------------------------------------
# 階段 1: 安裝依賴
# ---------------------------------------------------
FROM pnpm-env AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

# ---------------------------------------------------
# 階段 1b: 準備執行階段所需的 Prisma 與腳本依賴
# ---------------------------------------------------
FROM pnpm-env AS prisma-cli
WORKDIR /app
RUN --mount=type=bind,from=deps,source=/app,target=/deps \
    --mount=type=cache,id=pnpm,target=/pnpm/store \
    node -e ' \
      const fs = require("node:fs"); \
      const orig = JSON.parse(fs.readFileSync("/deps/package.json", "utf8")); \
      const versionOf = (name) => JSON.parse(fs.readFileSync(`/deps/node_modules/${name}/package.json`, "utf8")).version; \
      const overrides = Object.fromEntries( \
        Object.entries(orig.pnpm?.overrides ?? {}).filter(([, value]) => typeof value === "string" && !value.startsWith("$")) \
      ); \
      const manifest = { \
        name: "prisma-cli", \
        private: true, \
        dependencies: { \
          prisma: versionOf("prisma"), \
          "@prisma/adapter-pg": versionOf("@prisma/adapter-pg"), \
          bcryptjs: versionOf("bcryptjs"), \
        }, \
        pnpm: { onlyBuiltDependencies: ["@prisma/engines", "prisma"], ...(Object.keys(overrides).length > 0 ? { overrides } : {}) }, \
      }; \
      fs.writeFileSync("package.json", JSON.stringify(manifest, null, 2) + "\n"); \
    ' && \
    pnpm install --prod --no-optional --offline --config.node-linker=hoisted && \
    find node_modules -type d -empty -delete

# ---------------------------------------------------
# 階段 2: 建置應用程式
# ---------------------------------------------------
FROM pnpm-env AS builder
WORKDIR /app

# Build-time 環境變數（僅用於通過 Next.js build 驗證）
ARG NEXTAUTH_SECRET=build-time-placeholder-secret-32chars
ARG NEXTAUTH_URL=http://localhost:3000
ARG DATABASE_URL=postgresql://user:password@localhost:5432/db
ARG CRON_SECRET=build-time-placeholder-cron-secret-32chars
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
# NEXT_PUBLIC_UPLOAD_BASE_URL 不設預設值，local storage 使用相對路徑
# 切換到 CDN (R2) 時再透過 build-arg 傳入，例如:
# docker build --build-arg NEXT_PUBLIC_UPLOAD_BASE_URL=https://cdn.example.com
ARG NEXT_PUBLIC_UPLOAD_BASE_URL=
ARG NEXT_PUBLIC_APP_ENV=production
ARG NEXT_PUBLIC_GA_ID=
ARG NEXT_PUBLIC_GTM_ID=
ARG NEXT_PUBLIC_FB_PIXEL_ID=
# Newsletter reCAPTCHA v2 site key；空值時前台訂閱表單顯示不可用狀態、伺服器 fail closed
ARG NEXT_PUBLIC_RECAPTCHA_SITE_KEY=

ENV NEXTAUTH_SECRET=$NEXTAUTH_SECRET \
    NEXTAUTH_URL=$NEXTAUTH_URL \
    DATABASE_URL=$DATABASE_URL \
    CRON_SECRET=$CRON_SECRET \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_UPLOAD_BASE_URL=$NEXT_PUBLIC_UPLOAD_BASE_URL \
    NEXT_PUBLIC_APP_ENV=$NEXT_PUBLIC_APP_ENV \
    NEXT_PUBLIC_GA_ID=$NEXT_PUBLIC_GA_ID \
    NEXT_PUBLIC_GTM_ID=$NEXT_PUBLIC_GTM_ID \
    NEXT_PUBLIC_FB_PIXEL_ID=$NEXT_PUBLIC_FB_PIXEL_ID \
    NEXT_PUBLIC_RECAPTCHA_SITE_KEY=$NEXT_PUBLIC_RECAPTCHA_SITE_KEY

COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN pnpm exec prisma generate && pnpm run build

# ---------------------------------------------------
# 階段 3: 執行環境
# ---------------------------------------------------
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME="0.0.0.0"

# 建立非 root 使用者（含 home 目錄）
RUN groupadd --system --gid 1001 nodejs && \
    useradd --system --uid 1001 --gid nodejs --create-home nextjs && \
    mkdir .next && chown nextjs:nodejs .next

# 執行階段只用 node（伺服器、migration 與初始化腳本）；移除基底映像內建的 npm，
# 其隨附套件帶有可修補的 CRITICAL／HIGH 弱點（issue #81）
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

# 複製應用程式檔案
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# 複製 Prisma 相關檔案（用於 migration 和初始化）
# Migration: docker exec blog_app node node_modules/prisma/build/index.js migrate deploy
# 初始化: docker exec blog_app node scripts/init-admin.js
COPY --from=builder --chown=nextjs:nodejs /app/prisma ./prisma
COPY --from=builder --chown=nextjs:nodejs /app/prisma.config.ts ./
COPY --from=prisma-cli --chown=nextjs:nodejs /app/node_modules ./node_modules

# 複製初始化腳本
COPY --from=builder --chown=nextjs:nodejs /app/scripts ./scripts

USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
