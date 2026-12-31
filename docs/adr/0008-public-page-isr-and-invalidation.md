# ADR-0008: 公開頁以 ISR 快取，內容異動時整站失效

## Status

已採納（2026-12，issue #81）

## Context

公開頁原本全部是動態回應（`private, no-store`），每個請求都查資料庫。原因：

- 共用 layout 的 Navbar 以 `getSession()` 讀登入狀態，使整個公開站變成動態。
- 文章、分類、標籤頁沒有 `generateStaticParams`，即使移除 session 讀取仍是動態。

另外，Docker build 與 CI build 沒有資料庫；build 時預先產生的回退內容會在啟動後直接送出。
快取之後，讀取失敗時的回退內容也會被當成正常結果保存。

## Decision

1. 登入狀態移出共用 layout。後台入口由瀏覽器向 `GET /api/session/admin-entry`（`private, no-store`）取得。
2. 使用 Next 既有的 ISR：`/`、`/blog/[slug]`、`/category/[category]`、`/tag/[tag]` 設 `revalidate = 60`
   與回傳空陣列的 `generateStaticParams`；`expireTime: 300`；`isrFlushToDisk: false`（只用記憶體）。
3. `/` 以 `beforeFiles` rewrite 指到 `(frontend)/home/[view]`，build 時不預先產生；proxy 讓直接請求
   `/home/*` 回 404。
4. 公開內容異動後，route handler 呼叫 `revalidatePublicContent()`（`revalidatePath("/", "layout")`），
   整站公開頁一起失效。草稿改草稿、儲存未發布的變更不失效。失效失敗只記錄，不改變 API 回應。
5. 快取路由讀取失敗一律拋錯，不回退成預設內容。探索清單與訂閱表單維持原有的失敗隔離。
6. `/about`、`/contact`、`/privacy`、`/newsletter/*`、`/blog`、`/life`、`/search`、`/sitemap.xml` 維持動態。
7. 文章頁僅在草稿預覽模式下讀取 session 並逐次確認 `posts:write`，未登入或撤權時依一般訪客規則顯示。
8. 舊代稱的 301 轉址由 `proxy.ts` 負責（頁面的 `permanentRedirect` 只能回 308）。轉址回應標示 `no-store`，
   對照表存在行程記憶體，最長 60 秒更新，代稱或公開狀態異動後同一行程立即失效；不轉址的請求仍由 ISR 快取回應。

## Consequences

- 有流量的快取頁約 60 秒內反映時間到期類的變化（例如 `publishedAt` 到期），閒置頁最多 300 秒。
  瀏覽器端的站內導覽另有最多 5 分鐘的 router 快取。
- 新增任何會改變公開內容的寫入路由時，必須呼叫 `revalidatePublicContent()`。
- 整頁失效只能走這個入口；若日後要單頁失效首頁，目標是 `/home/index` 而不是 `/`。
- 資料庫中斷時，沒有快取或已失效的頁面回 500。已有快取的頁面重建失敗時，Next 會保留前一份並約每
  30 秒重試；超過 300 秒的頁面，觸發重建的那次請求回 500，之後仍先提供前一份。動態頁不再顯示回退導覽。
- 內容異動當下若剛好有同一頁正在產生，舊內容可能在失效之後才寫入快取，並被當成新的一份。
  時間窗口只有一次頁面產生的時間，最多殘留 300 秒；需要立即撤下內容時，請重新整理確認，必要時再儲存一次。
- 降級的探索清單與訂閱表單狀態最多被快取一個週期。
- 沒有 JavaScript 的管理者在前台看不到後台入口（`/admin` 仍可直接進入）。
- 快取在單一行程記憶體內，水平擴展時各實例各自失效，屆時需改用共用的 cache handler。
- **CDN：** 正式站在 Cloudflare 之後，目前 HTML 不在邊緣快取（`cf-cache-status: DYNAMIC`）。
  `revalidatePath` 清不到邊緣，因此**不可**在沒有「內容異動時同步清除 CDN」的情況下，
  為 HTML 加上 "Cache Everything" 規則。
- 緊急清除快取：`docker restart blog_app`。回復方式是以前一個 `BLOG_IMAGE_TAG` 重新部署。

## Alternatives

| 方案 | 不採用原因 |
|---|---|
| `/` 留在原位，接受 build 預先產生 | 回退內容會被送出 |
| build 後刪除產物 | 依賴 Next 內部檔案配置 |
| 自訂記憶體 `cacheHandler` | 失效語意需自行維護；handler 被移除時回退內容會無聲送出。保留為備案 |
| `force-dynamic` 加資料層快取 | 回應標頭仍是 `no-store` |
| `cacheComponents` | 需另行試作 |
| tag 失效 | 頁面沒有可掛 tag 的資料快取，且任何公開異動實際上影響所有頁面 |

## Verification

- ESLint（`web/eslint.config.mjs`）：禁止公開頁與共用元件匯入登入狀態、`cookies()`、`headers()`，
  以 `web/tests/unit/ci/public-cache-lint.test.ts` 固定。
- `web/scripts/assert-prerender-manifest.mjs`：CI build 後檢查。
- `web/scripts/verify-public-cache.mjs`：PR 的 Docker job 在正式映像上驗證。開發伺服器不快取，
  E2E 無法涵蓋。
