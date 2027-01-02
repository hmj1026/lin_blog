# 測試

| 類型 | 用途 | 位置 | 環境 | 指令 |
| --- | --- | --- | --- | --- |
| Unit | 領域規則、use case、API route、元件行為；資料庫以替身取代 | `tests/unit/` | Vitest `node` 或 `dom` | `pnpm run test` |
| Integration | 只有真實 PostgreSQL 才能驗證的行為：查詢、鎖定、交易、migration | `tests/integration/` | Vitest `node`，每個 worker 一個資料庫 | `pnpm run test:integration` |
| E2E | 瀏覽器中的關鍵流程與版面 | `tests/e2e/` | Playwright、正式建置、PostgreSQL | `pnpm run test:e2e` |
| E2E（替身） | 需要 CAPTCHA、寄信替身或故障注入的流程，標記 `DEV_SERVER` | `tests/e2e/` | Playwright、`next dev`、PostgreSQL | `pnpm run test:e2e:dev` |

同一行為由最快且能可靠驗證它的類型負責，較慢的類型不重複斷言。

Unit test 的環境由副檔名決定：`.test.ts` 使用 node，`.test.tsx` 使用 dom（jsdom）；需要渲染元件才用 `.tsx`。資料夾對應 `src/`，其中模組的 domain、application 與外部服務 adapter 放 `modules/<module>/`，Prisma repository 放 `repositories/`，CI 與 lint 規則放 `ci/`。

## 檢查清單

- [ ] 驗證可觀察的行為，不比對原始碼、class 名稱或文件文字；CI 安全設定的合約除外。
- [ ] 把程式故意改壞時，這個測試會失敗。
- [ ] 只模擬系統邊界（資料庫、session、外部服務、讀取 facade、模組組合根），不模擬自家的純函式。
- [ ] 等明確訊號或控制時鐘，不以耗時判定結果；元件的自動儲存用 `tests/unit/helpers/autosave-clock.ts` 推進時間；確認「沒有發生」時註明等待上限的理由。
- [ ] 並行測試先持有鎖，並以 `waitUntilBlocked` 確認操作已重疊；只用 `Promise.all` 可能依序完成，少了鎖也會通過。
- [ ] 可單獨執行，不依賴同檔前面的測試。
- [ ] 只有名稱或資料不同的案例寫成表格式測試。
- [ ] 刪除或合併測試前，先指出接手保護相同行為的測試。
