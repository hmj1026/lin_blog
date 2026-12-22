# Lin Blog

Next.js 部落格。程式都在 `web/`，`npm` 與 `npx` 指令也在那裡執行。對話、文件、註解與提交訊息使用正體中文。

## 工作方式

- 先寫會失敗的測試，再寫最少的程式讓它通過。寫測試前先讀 `web/tests/AGENTS.md`。
- 提交前執行 `npx prisma generate`、`npm run check`、`npm run test`；改到瀏覽器流程或版面時，加跑相關的 `npm run test:e2e`。檢查沒過時，訊息會指出該用的做法。
- 分支、PR 與提交格式見 `CONTRIBUTING.md` 第 3、4 節。
- 修改函式或類別前，先用 GitNexus 的 impact 查影響範圍，風險為 HIGH 或 CRITICAL 時告知使用者；改名用它的 rename；提交前用 detect-changes 確認只影響預期的範圍。
- 新增外部依賴前，先說明為何現有工具做不到。
- 同一個問題試三次仍失敗就停下，回報試過的做法、錯誤與替代方案。

## 檢查抓不到的規則

- 資料以 `deletedAt` 軟刪除。讀取時排除已刪除的文章、分類與標籤；公開頁以 `isReadablePost` 判斷文章能否顯示。
- 更新描述 GitHub Ruleset、Cloudflare 或主機設定的文件前，先查詢實際設定。

被糾正時，在同一個變更修正錯誤並讓它無法再發生：依序考慮架構、型別、lint 或 `scripts/repo-check.mjs`、測試，都做不到才寫在這裡。

## 尚待 lint 檢查的規則

- 頁面與元件從 `@/lib/server-queries` 讀取；只有寫入直接呼叫 `*UseCases`。
- 跨模組只用對方的 `index.ts` 或另外匯出的入口。
- 快取頁不攔截讀取錯誤（ADR-0008）。
- 分頁用 `loadPage`；連結用 `postPath`、`categoryPath`、`tagPath`；HTML 消毒用 `sanitizeContentByMode`、`prepareForRender`。
- API 回應用 `jsonOk`、`jsonError`、`handleApiError`。
- 後台表格用 `AdminTable`；`Button` 的 `onClick` 回傳操作的 Promise，不可用 `void` 丟掉。
- E2E 比較多個元素的位置用 `readBoxes`。

## Agent skills

- 領域詞彙在 `CONTEXT.md`，架構決策在 `docs/adr/README.md`。命名沿用既有詞彙；提案與 ADR 衝突時，指出編號與重新討論的理由。
- 議題與標籤的規則在 `docs/agents/issue-tracker.md`、`docs/agents/triage-labels.md`。
