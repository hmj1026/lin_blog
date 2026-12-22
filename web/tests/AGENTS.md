# TESTS KNOWLEDGE BASE

## 測試類型

| 類型 | 用途 | 位置與檔名 | 執行環境 | 指令（在 `web/`） |
| --- | --- | --- | --- | --- |
| Unit | 領域規則、use case、API route、元件行為；資料庫以替身取代 | `tests/unit/**/*.test.{ts,tsx}` | Vitest `node` 或 `dom` | `npm test` |
| Integration | 只有真實 PostgreSQL 才能驗證的行為：查詢、鎖定、交易、migration | `tests/integration/**/*.test.ts` | Vitest `node`，序列執行 | `npm run test:integration` |
| E2E | 瀏覽器中的關鍵流程與版面 | `tests/e2e/**/*.spec.ts` | Playwright + `next dev` + PostgreSQL | `npm run test:e2e` |

同一行為由最快且能可靠驗證它的類型負責；較慢的類型不重複斷言同一細節。

## node 或 dom

Unit test 的環境只由副檔名決定（`vitest.config.ts`）：

- `*.test.ts` → `node`，只載入 `src/test/setup.ts` 的環境變數。
- `*.test.tsx` → `dom`（jsdom），另由 `src/test/setup.dom.ts` 載入 jest-dom 與 React Testing Library 清理程序。
- 需要 DOM 或渲染元件才用 `.tsx`。不要以檔頭註解切換環境。
- 兩個 project 都保持檔案隔離；`server-only` 以 `src/test/mocks/server-only.ts` 取代。

## Unit test 放置位置

目錄對應 `src/`，`tests/unit/` 根目錄不放新測試。

| 資料夾 | 內容 |
| --- | --- |
| `modules/<module>/` | domain、application |
| `repositories/` | Prisma repository（模擬 `@/lib/db`） |
| `api/`、`app/`、`components/`、`hooks/`、`lib/`、`middleware/`、`prisma/` | 對應的 `src/` 或 `prisma/` |
| `validations/`、`rbac/` | Zod schema、權限矩陣 |
| `media/`、`storage/` | 媒體模組與儲存 adapter |
| `ci/`、`e2e/` | CI 合約、E2E 執行合約與輔助函式 |

`newsletter.*` 測試暫時留在根目錄，待 #79 完成後搬移。

大型測試依使用者行為拆檔，共用資料放在同資料夾的 `fixtures`／`mocks` 檔（例如 `components/admin/post-form/`、`modules/posts/posts.use-cases.*`）。

## 檢查清單

- [ ] 驗證可觀察的行為，不比對原始碼、class 名稱或文件文字。CI 安全與必要檢查的合約（SHA 固定、推送前掃描、audit 一律執行、安裝中文字型）除外。
- [ ] 把程式故意改壞時，這個測試會失敗。
- [ ] 只模擬系統邊界（資料庫、session、外部服務、讀取 facade、module 組合根）；不模擬自家的純函式。
- [ ] 不固定等待；等明確訊號或控制時鐘。負向觀察須註明目的與上限。
- [ ] 不以耗時判定結果。
- [ ] 不用 `skip`、`only`、重試或降低門檻。
- [ ] 每個測試可單獨執行，不依賴同檔前面的測試（延遲載入的元件要先行載入）。
- [ ] 只有名稱或資料不同的案例寫成表格式測試。
- [ ] 刪除或合併測試前，先指出接手保護相同行為的測試。

CI 的 Unit Tests 工作摘要列出各階段時間與最慢的測試檔，僅供參考。

## E2E AUTH FLOW

- Two mutually exclusive projects cover `tests/e2e/**/*.spec.ts`:
  - `chromium-authed` — admin-only specs listed in `AUTHED_SPECS`
    (`playwright.config.ts`); `use.storageState` is `AUTH_FILE`, produced by
    `global-setup.ts` after its admin warmup login. Test bodies do not call
    `loginAsAdmin()` again.
  - `chromium-anon` — everything else (`testIgnore: AUTHED_SPECS`); no
    storageState. Specs that need an admin session (e.g. editor preview in
    `isr-draft-preview.spec.ts`) call `loginAsAdmin()`/`login()` explicitly.
- Mixed-role specs inside `chromium-authed` (e.g. `admin-subscribers.spec.ts`)
  clear the inherited admin state per-`describe` with
  `test.use({ storageState: { cookies: [], origins: [] } })`, then log in
  explicitly with the role under test (or stay anonymous).
- Manual `browser.newContext()` (in `beforeAll`/`afterAll`, or
  `admin-management.spec.ts`) does **not** inherit project `use.storageState`.
  Pass `{ storageState: AUTH_FILE }` explicitly for admin access, or call
  `loginAsAdmin()` if the context needs its own real login (e.g. to seed data
  as a distinct user).
- `helpers/auth.ts` still owns `login()`/`loginAsAdmin()` for the auth
  exceptions above (login-flow tests, editor preview, mixed-role subgroups).

## 本機資料庫

E2E 與 integration 使用 `TEST_DATABASE_URL`；未設定時改用 `DATABASE_URL` 主機上的 `lin_blog_test`。
先執行一次 `npm run test:integration`，可建立該資料庫並套用 migration。
