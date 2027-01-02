# 本地開發指南

開發環境、常用指令、資料庫與應用管理腳本。分支、PR 與 commit 規範見 [CONTRIBUTING.md](../CONTRIBUTING.md)，發布見 [release.md](../release.md)。

## 系統需求

- Node.js：版本以 `web/.nvmrc` 為準
- PostgreSQL 15+
- Git

## 快速開始

所有 `pnpm` 指令都在 `web/` 執行。

```bash
git clone https://github.com/hmj1026/lin_blog.git
cd lin_blog

# 環境變數統一放在根目錄，web/ 用 symlink 讀取
cp .env.example .env
cd web && ln -sf ../.env .env

pnpm install
pnpm exec prisma generate
pnpm run db:push
pnpm run db:seed
pnpm run dev            # http://localhost:3000
```

`.env` 至少要設定：

```bash
DATABASE_URL="postgresql://postgres:password@localhost:5432/lin_blog"
NEXTAUTH_SECRET="your-random-secret-at-least-32-chars"   # pnpm run key:generate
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
| `pnpm run dev` | 啟動開發伺服器 |
| `pnpm run build` | 建置正式版本 |
| `pnpm run check` | ESLint、型別檢查與文件檢查 |
| `pnpm run test` | 單元測試 |
| `pnpm run test:integration` | 整合測試（真實 PostgreSQL，自動為每個 worker 建立資料庫） |
| `pnpm run test:e2e` | E2E 測試（正式建置） |
| `pnpm run test:e2e:dev` | 需要測試替身的 E2E 測試（`next dev`） |

測試類型與位置見 [測試規範](../web/tests/AGENTS.md)。

## 資料庫

Prisma schema 在 `web/prisma/schema.prisma`。

| 指令 | 用途 |
|---|---|
| `pnpm run db:push` | 同步 schema，不建立 migration（僅限開發） |
| `pnpm run db:migrate:dev --name <名稱>` | 建立並套用 migration |
| `pnpm run db:migrate:deploy` | 套用未執行的 migration（正式環境唯一方式） |
| `pnpm run db:migrate:status` | 檢查 migration 狀態 |
| `pnpm run db:seed` | 建立初始資料 |
| `pnpm exec prisma studio` | 以 GUI 管理資料 |

- 不要修改已套用的 `migrations/` 內容。
- 重置本機資料庫：`pnpm run db:push --force-reset` 後重新 seed。**這會刪除所有資料。**
- 刪除一律用 `deletedAt` 軟刪除，讀取時排除。
- 常用查詢欄位要建索引。

## 應用管理腳本（`web/scripts/`）

本機在 `web/` 執行 `node scripts/<檔名>`；正式環境執行 `docker exec blog_app node scripts/<檔名>`。伺服器維運腳本見 [scripts/README.md](../scripts/README.md)。

| 腳本 | 用途 |
|---|---|
| `init-admin.js` | 建立權限、角色、站點設定與預設分類。不建立使用者。**重跑會把 ADMIN／EDITOR 的權限重設為預設值**；EDITOR 預設含分類、標籤與頁面草稿（`pages:draft`），不含發布首頁、關於我與合作邀約 |
| `create-user.js` | 建立使用者 |
| `migrate-storage.js` | 把本機媒體搬到 R2／S3／GCS，見 [Storage 指南](storage.md#遷移既有檔案) |
| `generate-secret.js` | 產生 `NEXTAUTH_SECRET` |
| `check-users.ts` | 列出使用者的 Email、角色與密碼雜湊長度（`pnpm exec ts-node scripts/check-users.ts`） |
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

## 新增版型

版型必備頁首、頁尾、首頁與配色；內頁預設用共用範本，版型可以逐頁自訂。原因見 [ADR-0010](adr/0010-site-layout-registry.md) 與 [ADR-0011](adr/0011-layout-content-arrangement-layers.md)。以代號 `MAGAZINE` 為例，不需 migration，也不需修改後台切換與預覽：

1. 在 `web/src/modules/site-appearance/domain/index.ts` 的 `SITE_LAYOUT_REGISTRY` 登錄代號、名稱、說明，以及是否使用共用首頁設定（`usesHomepage`）。使用者的頁首與首頁須接受 `homepage` 屬性並以它取代公開內容，草稿預覽才會正確。
2. 建立 `web/src/components/layouts/magazine/`，放頁首、頁尾與首頁元件，不從其他版型的資料夾匯入。讀取失敗須往外拋，不可顯示預設內容（ADR-0008）。版型間共用的行為放在版型資料夾之外：頁首資料 `lib/server/storefront.ts`、手機選單 `hooks/use-mobile-menu.ts`、頁尾訂閱版位 `components/footer-newsletter-slot.tsx`。
3. 在 `web/src/components/layouts/index.tsx` 的 `LAYOUT_COMPONENTS` 加入這三個元件；漏掉任何一項就無法通過型別檢查。
4. 在同一資料夾建立 `theme.css`，選擇器比照 `editorial/theme.css`，並由 `web/src/app/globals.css` 匯入。必要的顏色與對比由 `control-contrast.test.ts` 檢查。
5. 執行 `pnpm run check`、`pnpm run test` 與 `pnpm exec playwright test site-layout`；切換、預覽、手機版與深色模式會依登錄清單逐一測試。

- `data-site-layout` 的值是代號的小寫。
- 版型專用的字型與大量樣式不放進 `globals.css`：另建 `"use client"` 元件匯入，再由載入檔以 `next/dynamic` 帶入頁首，其他版型的頁面才不會下載（見 `v9/styles-loader.tsx`）。
- 版型只需要改內頁的形狀或寫死的顏色時，在自己的 `theme.css` 以 `[data-site-layout="…"] main` 限定範圍覆寫（見 `notebook/theme.css`）；改動共用範本的工具類別時一併檢查這些覆寫。
- 結構不同時，在 `LAYOUT_COMPONENTS` 該版型的 `templates` 提供自己的元件；可用的鍵與資料見 `web/src/components/templates/types.ts`，沒提供的頁面用共用範本，不在路由或共用範本加版型分支。範本是只吃 props 的同步元件，資料讀取與能否公開由路由決定。
- 範本不匯入讀取模組（含 `next/headers`）。內文在路由處理後傳入（已消毒的是 `html`；原始 HTML 文章是未消毒的 `rawHtml`，只交給 `RawHtmlPostFrame`），探索面板以 `discovery` slot 傳入；文章與案例的結構化資料與瀏覽計數由路由輸出，範本不用處理。
- 版型範本放在 `web/src/components/layouts/<版型>/templates/`。用到瀏覽器端元件（包含共用的卡片、表單）時，另建 `"use client"` 載入檔以 `next/dynamic` 匯入，範本匯入載入檔；直接匯入會讓所有版型的每一頁都載入它。載入檔的 `dynamic()` 只傳匯入函式：`ssr: false` 會讓伺服器畫面缺少這段內容，`loading` 會加上一層 Suspense，先顯示替代畫面再換成內容。
- 上兩點由 `web/tests/unit/ci/page-template-imports.test.ts` 檢查。
- 路由只匯入自己用到的共用範本，交給 `getTemplate`。集中匯入全部範本會讓每一頁多載其他頁的瀏覽器程式。
- 首頁最後一個區塊要緊接頁尾時，在首頁根節點加上 `data-flush-bottom`。
- 移除版型前先在後台切換到其他版型；不認得的代號會顯示經典版，並記錄 `appearance.stored_value_invalid`。

## 後台外觀

後台配色集中在 `web/src/app/admin.css`，只在 `.admin-layout` 內生效；後台頁面不使用寫死的色階或 `dark:` 樣式，由 `web/tests/unit/ci/admin-theme.test.ts` 檢查。

| 需要 | 使用 |
|---|---|
| 頁面標題與主要操作 | `AdminPageHeader` |
| 卡片、輸入欄位 | `admin-card`、`admin-input` 樣式 |
| 狀態標籤 | `StatusBadge`，文字須能單獨說明狀態 |
| 操作結果 | `AdminFeedback` |
| 確認視窗 | `ConfirmationDialog` |
| 取消與離開提醒 | `useUnsavedChanges`；逐列編輯搭配 `useSavedRows` |

新增後台頁面時，把路徑加入 `web/tests/e2e/admin-visual.spec.ts`，並更新 [互動項目驗收表](admin-interactions.md)。

與業主示意圖（2026-12-24）的差異：

| 項目 | 示意圖 | 採用 | 原因 |
|---|---|---|---|
| 字級 | 多為 8–11px | 內文 14px、輔助文字 12px 以上 | 可讀性 |
| 次要文字 | `#737a73` | `#626962` | 對比至少 4.5:1 |
| 綠色文字與連結 | `#657b69` | `#566b5a` | 同上 |
| 待處理標籤文字 | `#93683e` | `#7f5731` | 同上 |
| 輸入框外框 | `#d9dfd9` | `#7f8880` | 對比至少 3:1 |
| 側欄次要文字 | `#8e9b92` | `#9fb0a4` | 小字更清楚 |
| 選單 | 一組 10 項 | 六項加頁籤，另含使用者、角色與活動紀錄 | 示意圖缺少現有功能 |
| 側欄品牌圖 | 「靈」字方框 | 與分頁圖示相同的書本圖形 | 全站一致 |
