# 本地開發指南

開發環境、常用指令、資料庫與應用管理腳本。分支、PR 與 commit 規範見 [CONTRIBUTING.md](../CONTRIBUTING.md)，發布見 [release.md](../release.md)。

## 系統需求

- Node.js：版本以 `web/.nvmrc` 為準
- PostgreSQL 15+
- Git

## 快速開始

所有 `npm`、`npx` 指令都在 `web/` 執行。

```bash
git clone https://github.com/hmj1026/lin_blog.git
cd lin_blog

# 環境變數統一放在根目錄，web/ 用 symlink 讀取
cp .env.example .env
cd web && ln -sf ../.env .env

npm install
npx prisma generate
npm run db:push
npm run db:seed
npm run dev            # http://localhost:3000
```

`.env` 至少要設定：

```bash
DATABASE_URL="postgresql://postgres:password@localhost:5432/lin_blog"
NEXTAUTH_SECRET="your-random-secret-at-least-32-chars"   # npm run key:generate
NEXTAUTH_URL="http://localhost:3000"
```

`db:seed` 建立的本機管理員為 `admin@lin.blog`／`admin`；可用 `ADMIN_EMAIL`、`ADMIN_PASSWORD` 覆寫。

### 用 Docker 啟動 PostgreSQL

```bash
docker run -d --name postgres \
  -e POSTGRES_PASSWORD=password -e POSTGRES_DB=lin_blog \
  -p 5432:5432 postgres:15-alpine
```

## 常用指令

| 指令 | 說明 |
|---|---|
| `npm run dev` | 啟動開發伺服器 |
| `npm run build` | 建置正式版本 |
| `npm run check` | ESLint、型別檢查與文件檢查 |
| `npm run test` | 單元測試 |
| `npm run test:integration` | 整合測試（真實 PostgreSQL，自動建立 `lin_blog_test`） |
| `npm run test:e2e` | E2E 測試 |

測試類型與位置見 [測試規範](../web/tests/AGENTS.md)。

## 資料庫

Prisma schema 在 `web/prisma/schema.prisma`。

| 指令 | 用途 |
|---|---|
| `npm run db:push` | 同步 schema，不建立 migration（僅限開發） |
| `npm run db:migrate:dev -- --name <名稱>` | 建立並套用 migration |
| `npm run db:migrate:deploy` | 套用未執行的 migration（正式環境唯一方式） |
| `npm run db:migrate:status` | 檢查 migration 狀態 |
| `npm run db:seed` | 建立初始資料 |
| `npx prisma studio` | 以 GUI 管理資料 |

- 不要修改已套用的 `migrations/` 內容。
- 重置本機資料庫：`npm run db:push -- --force-reset` 後重新 seed。**這會刪除所有資料。**
- 刪除一律用 `deletedAt` 軟刪除，讀取時排除。
- 常用查詢欄位要建索引。

## 應用管理腳本（`web/scripts/`）

本機在 `web/` 執行 `node scripts/<檔名>`；正式環境執行 `docker exec blog_app node scripts/<檔名>`。伺服器維運腳本見 [scripts/README.md](../scripts/README.md)。

| 腳本 | 用途 |
|---|---|
| `init-admin.js` | 建立權限、角色、站點設定與預設分類。不建立使用者。**重跑會把 ADMIN／EDITOR 的權限重設為預設值** |
| `create-user.js` | 建立使用者 |
| `migrate-storage.js` | 把本機媒體搬到 R2／S3／GCS，見 [Storage 指南](storage.md#遷移既有檔案) |
| `generate-secret.js` | 產生 `NEXTAUTH_SECRET` |
| `check-users.ts` | 列出使用者的 Email、角色與密碼雜湊長度（`npx ts-node scripts/check-users.ts`） |
| `check-slugs.js` | 列出格式異常的文章、分類與標籤代稱 |

建立使用者時，密碼由 `ADMIN_PASSWORD` 傳入（至少 6 字元）；`--email` 必填，`--name` 選填，`--role` 預設 `ADMIN`。

```bash
# 本機
ADMIN_PASSWORD=your-password node scripts/create-user.js \
  --email=admin@example.com --name="Admin" --role=ADMIN

# 容器內
ADMIN_PASSWORD=your-password docker exec -e ADMIN_PASSWORD blog_app \
  node scripts/create-user.js --email=admin@example.com --name="Admin" --role=ADMIN
```
