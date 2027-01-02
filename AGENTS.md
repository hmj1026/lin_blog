# Lin Blog

Next.js 部落格。程式都在 `web/`，`pnpm` 指令也在那裡執行。對話、文件、註解與提交訊息使用正體中文。

提交前執行 `pnpm exec prisma generate`、`pnpm run check`、`pnpm run test`。

- 修改函式或類別前，先用 GitNexus 的 impact 查影響範圍，風險為 HIGH 或 CRITICAL 時告知使用者；改名用它的 rename；提交前用 detect-changes 確認只影響預期的範圍。
- 新增外部依賴前，先說明為何現有工具做不到。
- 同一個問題試三次仍失敗就停下，回報試過的做法、錯誤與替代方案。
- 資料以 `deletedAt` 軟刪除，讀取時排除已刪除的資料；公開頁以 `isReadablePost` 判斷文章能否顯示。
- 更新描述 GitHub Ruleset、Cloudflare 或主機設定的文件前，先查詢實際設定。

## 重複犯過的錯

違反時檢查會指出該用的函式。被糾正時先修正，再加一列；已在表中卻沒有檢查擋下，就在同一次變更補上檢查。錯誤不可能再發生時刪除該列。

| 規則 | 由什麼保證 |
| --- | --- |
| 日期與時間以台北時間顯示，只用 `@/lib/format` | ESLint |
| 錯誤原文不給使用者看 | ESLint |
| 公開頁網址只用 `@/lib/utils/url` | ESLint |
| Prisma 錯誤碼（`P2002`／`P2025`）只在模組 `infrastructure/prisma/` 轉換 | ESLint |
| 按鈕在 hydration 完成前停用 | `Button`、`PlainButton` 內建；原生按鈕由 ESLint 擋下 |
| 個資與憑證頁不載入第三方追蹤，站內換頁自動重載 | `web/src/lib/tracking-marker.ts`（`isNoTrackingPath`）與根版面 `AnalyticsLoader` |
| E2E 等 hydration 完成才移動焦點或按鍵 | ESLint |
| E2E 不因限流互相影響 | `web/tests/e2e/helpers/production-server.cjs` 讓每個請求使用不同來源；開發模式由 `web/playwright.dev.config.ts` 關閉一般 API 限流 |
| 後台寫入端點一律經 `guardedRoute`（含同源與 `no-store`） | `web/tests/unit/ci/api-write-guard.test.ts`、`web/tests/unit/ci/api-write-behavior.test.ts` |
| 寫入後更新公開頁快取與文件路徑同步 | `pnpm run check:repo` |
| 讀取時排除 `deletedAt` | 文章的分類與標籤由型別保證；所有軟刪除模型讀取由 `web/tests/unit/ci/soft-delete-queries.test.ts` 檢查 |
