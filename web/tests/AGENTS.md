# 測試

| 類型 | 用途 | 位置 | 環境 | 指令 |
| --- | --- | --- | --- | --- |
| Unit | 領域規則、use case、API route、元件行為；資料庫以替身取代 | `tests/unit/` | Vitest `node` 或 `dom` | `npm test` |
| Integration | 只有真實 PostgreSQL 才能驗證的行為：查詢、鎖定、交易、migration | `tests/integration/` | Vitest `node`，序列執行 | `npm run test:integration` |
| E2E | 瀏覽器中的關鍵流程與版面 | `tests/e2e/` | Playwright、`next dev`、PostgreSQL | `npm run test:e2e` |

同一行為由最快且能可靠驗證它的類型負責，較慢的類型不重複斷言。

Unit test 的環境由副檔名決定：`.test.ts` 使用 node，`.test.tsx` 使用 dom（jsdom）；需要渲染元件才用 `.tsx`。資料夾對應 `src/`，其中 domain 與 application 放 `modules/<module>/`，Prisma repository 放 `repositories/`，CI 與 lint 規則放 `ci/`。

## 檢查清單

- [ ] 驗證可觀察的行為，不比對原始碼、class 名稱或文件文字；CI 安全設定的合約除外。
- [ ] 把程式故意改壞時，這個測試會失敗。
- [ ] 只模擬系統邊界（資料庫、session、外部服務、讀取 facade、模組組合根），不模擬自家的純函式。
- [ ] 等明確訊號或控制時鐘，不以耗時判定結果；確認「沒有發生」時註明等待上限的理由。
- [ ] 可單獨執行，不依賴同檔前面的測試。
- [ ] 只有名稱或資料不同的案例寫成表格式測試。
- [ ] 刪除或合併測試前，先指出接手保護相同行為的測試。

## E2E 登入

- 只需管理員權限的 spec 加入 `playwright.config.ts` 的 `AUTHED_SPECS`，不必再登入；其他 spec 以 `helpers/auth.ts` 登入。
- `browser.newContext()` 不沿用專案的登入狀態，需要時傳入 `storageState: AUTH_FILE`。
- 在 `AUTHED_SPECS` 內測其他角色時，先以 `test.use({ storageState: { cookies: [], origins: [] } })` 清除登入狀態。

## 本機資料庫

E2E 與 integration 使用 `TEST_DATABASE_URL`；未設定時改用 `DATABASE_URL` 主機上的 `lin_blog_test`。先執行一次 `npm run test:integration`，可建立該資料庫並套用 migration。
