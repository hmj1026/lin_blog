# ci-cd-pipeline Specification

## Purpose
定義持續整合與持續部署流程的需求，包括 CI 品質關卡、可重現的容器映像建置、受保護分支需通過 CI 檢查方可合併，以及自動化的部署工作流程。
## Requirements
### Requirement: Continuous Integration Quality Gate
系統 SHALL 提供 `ci.yml`，在每個對 `main` 或 `develop` 的 Pull Request，以及 `docker-build.yml` 以 `workflow_call`
呼叫時，依下列沿用條件決定是否執行完整品質檢查：ESLint、TypeScript 型別檢查、Vitest 單元測試、PostgreSQL 整合測試與
Next.js 正式建置。任一步驟失敗時 workflow SHALL 判定為失敗。

所有工作 SHALL 使用 `web/.nvmrc` 指定的單一 Node.js 主版本，不使用版本矩陣；工作名稱 SHALL NOT 包含 Node.js
版本，升級時不必修改 `main` 的必要檢查。

`docker-build.yml` 對 `main` 的推送 SHALL 套用 `paths` 過濾，只修改文件時不重建映像。GitHub 推送 tag 時不評估
`paths`，因此 `v*.*.*` 一定會建置映像。`ci.yml` 與 `e2e.yml` 的 `pull_request` 觸發 SHALL NOT 套用 `paths`，否則不符合
路徑的 PR 不會產生必要檢查，永遠無法合併。

`ci.yml` SHALL NOT 保留獨立的 `push` 觸發；合併到 `main` 後的驗證由 `docker-build.yml` 呼叫 `ci.yml` 提供。

PR 由 `ci.yml` 單獨負責品質檢查。符合路徑的 PR 另由 `docker-build.yml` 建置本機映像並驗證啟動與健康狀態，不推送映像。

推送 main 或版本 tag、同一儲存庫的 main 回併 develop 時，只沿用本庫成功的 Docker push 流程中，由相同 SHA 的 `ci.yml` 實際完成的五項成功檢查（含 PostgreSQL 整合測試）。查無紀錄、API 錯誤或驗證不符均重跑完整 CI。依 [GitHub PR 事件語意](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request)，回併比對合併預覽的 `github.sha`，即使來源分支已通過，預覽 SHA 不同仍須重跑。PR 紀錄不能證明來源提交通過。

#### Scenario: 正式映像必須通過品質檢查
- **WHEN** 查不到完全相同 SHA 的合格紀錄
- **THEN** 系統 SHALL 執行完整 CI，未通過不得建置或推送正式映像

#### Scenario: Pull request triggers the quality gate
- **GIVEN** 一個對 `main` 或 `develop` 的 Pull Request
- **WHEN** CI workflow 被觸發
- **THEN** 系統除符合沿用條件的回併外，執行 lint、typecheck、unit test、integration test 與 build，
  且不因變更路徑而略過任何步驟

#### Scenario: Reusable CI call uses the same Node.js version
- **GIVEN** `docker-build.yml` 以 `workflow_call` 呼叫 CI workflow
- **WHEN** CI workflow 執行
- **THEN** 使用的 Node.js 版本與 PR 相同，皆來自 `web/.nvmrc`

#### Scenario: Docker build filters branch pushes by path but never tags
- **GIVEN** 一個僅修改文件(未觸及 `web/**`)的 commit 被 push 到 `main`
- **WHEN** `docker-build.yml` 的 `push` 觸發評估其 `paths` 過濾
- **THEN** 該 push 被略過、不重建映像;但若改為推送 `v*.*.*` tag,則因 tag 不評估 path
  filter,映像建置一定執行

#### Scenario: Documentation-only main push may skip post-merge image CI
- **GIVEN** 一個僅修改文件且未觸及 `web/**` 或 Docker/CI workflow 的 commit 被 push 到 `main`
- **WHEN** `docker-build.yml` 評估 branch push 的 `paths` 過濾
- **THEN** Docker workflow 與其 reusable CI 可被略過;此行為不得被誤報為 E2E
  或一般 CI 失敗

#### Scenario: Failing check blocks the workflow
- **GIVEN** 某次提交導致 ESLint、typecheck、unit test 或 build 其中之一失敗
- **WHEN** CI workflow 執行
- **THEN** workflow 整體結果為失敗,且該 PR 的檢查狀態顯示為未通過

#### Scenario: Prisma client generated before type-dependent steps
- **GIVEN** 專案的 typecheck / test / build 依賴 Prisma 生成的型別
- **WHEN** CI workflow 執行
- **THEN** 系統在 typecheck、test、build 之前先執行 `prisma generate`

#### Scenario: Merge to main is verified via the image build workflow
- **GIVEN** 一個符合 `docker-build.yml` branch `paths` 過濾的 commit 被 merge 到 `main`
- **WHEN** `docker-build.yml` 的 `push` 觸發啟動
- **THEN** 該 workflow 內部以 `workflow_call` 呼叫 CI workflow,並在 CI 通過後才
  執行映像建置與推送;CI workflow 自身不會因為這次 merge 而再被 `push` 觸發一次
  (合併後的 CI 只跑一次)

### Requirement: ESLint react-hooks v6 規則恢復上游嚴格度

`web/eslint.config.mjs` SHALL 移除 upgrade-nextjs-16 期間對 `react-hooks/set-state-in-effect`、`react-hooks/purity`、`react-hooks/error-boundaries`、`react-hooks/immutability` 的 warn 降級 override,恢復 `eslint-config-next@16` 預設 error。既有 14 處命中 SHALL 逐一以不改變可觀察行為的方式修正;`npm run lint` SHALL 無任何 react-hooks 規則之 error 或 warning。

#### Scenario: Lint gate 回復嚴格度且行為不變

- **GIVEN** 14 處命中已依 React 官方建議手法重構且 warn override 已移除
- **WHEN** 執行 `npm run check`、unit、integration 與全套 Playwright E2E
- **THEN** lint 0 errors 且無 react-hooks warnings,所有測試通過,ThemeProvider/hydration gate 等行為與基線一致

### Requirement: Reproducible Container Image
系統 SHALL 提供一個 multi-stage `Dockerfile` 與 `docker-compose.yml`（app + postgres），使專案可在本機以容器方式建置並執行，且 `.dockerignore` 排除非必要檔案。

#### Scenario: Local docker build succeeds
- **WHEN** 開發者在專案根目錄執行 `docker compose up -d --build`
- **THEN** app 與 postgres 服務成功建置並啟動，app 可透過設定的埠對外服務

### Requirement: Dependency and Supply Chain Checks
CI SHALL 在每次執行 `ci.yml` 時以獨立 job `Production Dependency Audit` 檢查正式環境依賴，不受 CI 沿用條件影響。未被未到期例外（指定套件與公告、理由、追蹤議題、到期日）涵蓋的 high／critical 公告、過期例外，以及 `npm audit`／registry 失敗或無法辨識的輸出 SHALL 使檢查失敗；moderate 只列出。`docker-build.yml` SHALL 在 PR 映像驗證與推送 GHCR 前掃描映像，有修補版的 CRITICAL SHALL 中止流程，HIGH SHALL 列於 job summary，且推送的映像 SHALL 為掃描過的同一個映像。所有 workflow 的第三方 `uses:` SHALL 固定到完整 commit SHA 並註記版本。

#### Scenario: New advisory in an excepted package
- **WHEN** 已列例外的套件出現另一則 high／critical 公告
- **THEN** 依賴弱點檢查失敗

#### Scenario: Fixable critical vulnerability in the image
- **WHEN** 映像含有可修補的 CRITICAL 弱點
- **THEN** 流程失敗且映像不推送至 GHCR

### Requirement: Commit Message Checks
CI SHALL 在 PR 以獨立 job `Commit Messages` 檢查該 PR 新增的每個非合併提交：標題 SHALL 符合 `CONTRIBUTING.md` 第 4 節的格式與 `type` 清單，且 SHALL NOT 包含 AI 工具的署名。已在 `main` 或 `develop` 的提交 SHALL NOT 重新檢查。

#### Scenario: Subject without a type
- **WHEN** PR 新增的提交標題沒有 `type`，或使用全形冒號
- **THEN** 檢查失敗並指出該提交

#### Scenario: Release pull request
- **WHEN** 由 `develop` 對 `main` 開發布 PR，內含先前已合併的不合格提交
- **THEN** 這些提交不重新檢查，不影響發布

### Requirement: Protected Branch Merge Requires Passing CI
系統 SHALL 以 GitHub Ruleset 保護 `main`：禁止刪除與強制推送，且分支須與 `main` 同步並通過 6 項必要檢查才能合併：
`Lint`、`Type Check`、`Unit Tests`、`Build`、`Integration Tests (PostgreSQL)`、`Merge Playwright reports`。
Ruleset 不要求 Code Review 核准。

所有對 `main` 的 PR SHALL 實際執行這 6 項檢查，任一 E2E 分片失敗時合併報告 SHALL 失敗。修改檢查對應的工作名稱時，
SHALL 在下一個對 `main` 的 PR 建立之前更新 Ruleset，並以 GitHub API 確認；查詢方式見 `docs/deployment.md`。

#### Scenario: Merge blocked until CI passes
- **GIVEN** 一個目標為 `main` 的 Pull Request 且其必要檢查尚未通過
- **WHEN** 使用者嘗試合併該 PR
- **THEN** 系統阻擋合併，直到 6 項檢查都通過

#### Scenario: Upgrading Node.js does not change required checks
- **GIVEN** `web/.nvmrc` 改為新的 Node.js 主版本
- **WHEN** 下一個目標為 `main` 的 Pull Request 建立
- **THEN** 檢查名稱不變，PR 不會等待不再產生的檢查

### Requirement: Continuous Deployment Workflow
若專案選擇啟用自動化部署（本能力對應 tasks §4，屬選配範疇），系統 SHALL 提供一個 CD workflow，於 push 到 `develop` 時自動部署至 Staging，並提供手動觸發的 Production 部署；若專案改採平台原生部署（如 Vercel），則可於實作階段決議不啟用此 workflow。

> 註（2026-07-05）：`cd.yml` 已實作但決議暫緩啟用 — 實際登入正式機確認 Staging 主機
> 未建置、GitHub Environments 未設定必要 secrets，首次自動觸發已因缺少
> `DEPLOY_HOST` 失敗（`gh run 28722905740`）。已移除自動觸發、以 `if: false` 擋下
> 兩個部署 job，並執行 `gh workflow disable cd.yml`，正式環境持續採用人工執行
> `/var/www/products/deploy.sh`（來源為 `scripts/deploy.sh`）。細節見 `docs/private/staging-deploy-guide.md`（本機限定，
> 已列入 `.gitignore`，未納入版控）。

#### Scenario: Push to develop deploys to staging
- **GIVEN** 一個成功通過 CI 的 commit 被 push 到 `develop`
- **WHEN** CD workflow 被觸發
- **THEN** 系統自動將該版本部署至 Staging 環境

#### Scenario: Production deploy is manually triggered
- **WHEN** 維運者手動觸發 Production 部署
- **THEN** 系統以指定版本部署至 Production 環境

### Requirement: CI Run Deduplication and Concurrency Control
系統 SHALL 為 `ci.yml`、`docker-build.yml`、`e2e.yml` 設定 `concurrency` 群組，讓
同一 ref / 同一觸發來源下較舊的執行中 run 在有新 run 產生時被取消（`e2e.yml` 的
`cancel-in-progress` 依手動測試體驗決定，預設不砍進行中的手動 run），以避免重複消耗
Actions 執行分鐘數。

reusable workflow（`workflow_call`）呼叫 CI 的執行，SHALL 與 CI workflow 自身其他
觸發方式（`pull_request`）的執行互不干擾、不會互相取消對方的 run。

系統 SHALL 為 `ci.yml`、`e2e.yml` 及 reusable CI 的呼叫端（`docker-build.yml`）設定
top-level 最小權限 `permissions: { contents: read }`；僅映像 build-push job 保留
`packages: write`，查詢既有 CI 結果的 job 與其呼叫端另有 `actions: read`。因 reusable workflow 的權限只能被呼叫端**降低**、無法提升，呼叫端
SHALL 自行宣告最小權限。

#### Scenario: Rapid consecutive pushes cancel stale runs
- **GIVEN** 對同一個已開啟的 Pull Request 在短時間內連續 push 兩次
- **WHEN** 第二次 push 觸發新的 CI run
- **THEN** 系統取消第一次仍在執行中的 run，只保留最新一次的結果

#### Scenario: Reusable CI call does not collide with unrelated triggers
- **GIVEN** `docker-build.yml` 的 `push` 觸發以 `workflow_call` 呼叫 CI workflow，
  同時有另一個開發者對 `develop` 開啟 Pull Request 觸發 CI workflow 自身的
  `pull_request` 事件
- **WHEN** 兩者幾乎同時執行
- **THEN** 系統將兩者視為不同的 concurrency 群組，兩個 run 都能正常執行到完成，
  不會有任一方被誤取消

#### Scenario: Workflows run with least-privilege token
- **GIVEN** CI 與 e2e workflow 及 reusable CI 呼叫端
- **WHEN** workflow 執行
- **THEN** 其 `GITHUB_TOKEN` 權限為 `contents: read`；只有映像 build-push job 具備
  `packages: write`，查詢既有 CI 結果的 job 與其呼叫端具備 `actions: read`

### Requirement: Consistent Runtime Version Pinning
`web/.nvmrc` SHALL 為 Node.js 主版本的唯一依據，CI 與 E2E 皆由它取得版本；`web/Dockerfile` 的基底映像與
`web/package.json` 的 `engines.node` 下界 SHALL 使用相同主版本。CI SHALL 檢查這些宣告一致，不一致時失敗。

E2E workflow 與 CI integration-test 使用的 Postgres service image 主版本 SHALL 與
`docker-compose.yml`(正式環境使用的版本)保持一致。

#### Scenario: Local and CI use a consistent Node baseline
- **GIVEN** 開發者在本機執行 `nvm use` 或相容工具讀取 `.nvmrc`
- **WHEN** 開發者接著在本機執行測試或建置
- **THEN** 使用的 Node.js 主版本與 CI 相同，且符合 `web/package.json` 的 `engines.node`

#### Scenario: CI asserts runtime baseline declarations agree
- **GIVEN** `web/Dockerfile`、`web/.nvmrc`、`web/package.json` 的 `engines.node`、
  `e2e.yml` 與 `ci.yml` integration-test 的 postgres 版本宣告
- **WHEN** CI 的一致性檢查 step 執行
- **THEN** 若任一宣告與其他不相符,該 step SHALL 失敗,阻止漂移進入主分支

#### Scenario: E2E Postgres matches the compose/production version
- **GIVEN** `docker-compose.yml` 定義的 postgres image 版本
- **WHEN** `e2e.yml` 或 `ci.yml` integration-test 啟動其 Postgres service 容器
- **THEN** 三者使用相同的 Postgres 主版本,避免測試與正式環境行為出現版本落差

### Requirement: E2E Cross-Machine Sharding

E2E workflow（`e2e.yml`）SHALL 以 `strategy.matrix` 預設分為 3 片，使用
Playwright `--shard=<i>/3` 跨 runner 並行執行。每片 SHALL 維持 `workers: 1`、
`fail-fast: false`，並具備獨立的 Postgres service、migration、seed 與 dev
server。分片數只有在效能量測未達門檻時才 MAY 提高至 4，且不得省略基線與
runner-minutes 比較。

#### Scenario: 測試跨三片並行且每個測試只執行一次

- **GIVEN** 一個對 `main` 或 `develop` 的 Pull Request
- **WHEN** E2E workflow 觸發
- **THEN** matrix 啟動 3 個 runner，每片以正確的 `--shard` 執行，Playwright list 結果顯示每個測試恰好被一個 project／shard 選取，片內維持單一 worker

#### Scenario: 單片失敗不取消其他分片但 workflow 仍失敗

- **WHEN** 某一分片測試失敗
- **THEN** 其餘分片仍執行完成，且 workflow 最終結果反映 e2e matrix 有失敗

### Requirement: E2E Browser Cache and Redundant Build Removal

E2E workflow SHALL 以 lockfile 中實際解析的 Playwright 版本建立 browser binary
cache key。每個 runner SHALL 實際安裝 Chromium 所需的 OS dependencies，並確認
中文字型可用，缺少時 SHALL 失敗；cache miss 時才下載 Chromium binary。確認 `npm run build` 不為 E2E 的 migration、seed 或
`next dev` 提供必要產物後，E2E job SHALL NOT 保留該步驟；production build
驗證由 `ci.yml` 的 build job 提供。

#### Scenario: 瀏覽器快取命中時略過 binary 下載

- **GIVEN** 先前 run 已快取相同 Playwright 版本的 Chromium binary
- **WHEN** E2E job 執行 browser install steps
- **THEN** OS dependencies 仍具備，且不重新下載 Chromium binary

#### Scenario: E2E job 不重複建置

- **WHEN** E2E job 執行
- **THEN** 不執行 `npm run build`；E2E 直接對 `next dev` 測試，PR 的 production build 由 `ci.yml` 覆蓋

### Requirement: E2E Sharded Report Merging

E2E workflow SHALL 在 CI 使用 blob + list reporter。每個分片 SHALL 以
`if: always()` 上傳名稱含 shard index 的 blob artifact；trace 與 screenshot
SHALL 僅在分片失敗時上傳。合併 job SHALL `needs` 所有分片並以 `if: always()`
下載所有可得 blob，僅取得 `web/package-lock.json` 鎖定的 Playwright CLI，
使用 `playwright merge-reports` 產生單一 HTML artifact，無須安裝整套應用程式依賴。
合併 job 不得把 e2e matrix 的失敗轉為 workflow success。

#### Scenario: 分片報告合併為單一 HTML

- **GIVEN** 所有 E2E 分片皆已完成並上傳各自的 blob 報告
- **WHEN** 合併 job 執行
- **THEN** 下載全部 blob 並產生單一合併 HTML 報告 artifact

#### Scenario: 失敗分片仍可產出報告

- **WHEN** 某一分片測試失敗
- **THEN** 該分片仍上傳 blob 與 trace／screenshot，merge job 仍執行並可產出部分 HTML，且 workflow 最終判定失敗

### Requirement: E2E Runtime Improvement Measurement

E2E workflow 變更 SHALL 以至少三次成功的改造前與改造後 run 比較
critical-path wall-clock 與總 runner-minutes。critical path SHALL 從 E2E matrix
開始計算至 merge HTML artifact 上傳完成；成功門檻 SHALL 為改造後 P50 critical
path 不高於基線 P50 的 70%，且總 runner-minutes 不超過基線的 1.5 倍。未達
門檻時 SHALL NOT 將 change 標記為完成。

#### Scenario: 效能改善達標

- **GIVEN** 三次以上成功的 baseline 與 after run 數據
- **WHEN** 綜合計算 P50 critical path 與 runner-minutes
- **THEN** after critical path ≤ baseline 的 70%，runner-minutes ≤ baseline 的 1.5 倍，並記錄每片 duration

#### Scenario: 效能未達標時不得誤報完成

- **WHEN** after run 未達任一門檻
- **THEN** 保留變更為未完成，並調整 shard／warmup 成本或回退低收益工作，不以測試全綠取代效能驗收

### Requirement: Production Release Readiness Verification
正式對外 release 前，系統 SHALL 完成一次於 production 主機以 immutable image tag（版本號或 commit SHA，禁止 `latest`）執行的實機部署驗證，涵蓋 registry 認證、runtime secrets 齊備檢核、資料庫 migration 與 health check；且 release HEAD SHALL 具備可追溯的 GitHub CI 與 E2E workflow run 證據。當 branch protection 設定無法以 GitHub API 驗證（如 plan 限制回應 403）時，維運者 SHALL 以替代方式（UI 檢視、`gh api` rulesets endpoint 或 ruleset export）驗證並將程序與結果留存於部署文件。

#### Scenario: First production deploy verified with immutable tag
- **GIVEN** production 主機已完成 `docker login ghcr.io`（classic PAT，`read:packages`）且 runtime secrets/env（含 fail-closed 變數）齊備
- **WHEN** 維運者以 immutable `BLOG_IMAGE_TAG` 執行 `deploy.sh`
- **THEN** 部署流程依序完成 image pull、資料庫 readiness、`prisma migrate deploy` 與 `localhost:3100` health check，且結果記錄於部署驗證紀錄

#### Scenario: Deploy rejected without immutable tag
- **WHEN** `BLOG_IMAGE_TAG` 未設定或為可變 tag（如 `latest`）
- **THEN** 部署腳本拒絕執行並回報錯誤

#### Scenario: Release HEAD has CI and E2E run evidence
- **GIVEN** 一個 develop→main 的 release PR
- **WHEN** 該 PR 觸發 CI 與 E2E workflows
- **THEN** release HEAD 具備 branch protection 綁定的全部 required status contexts與 E2E run 的可追溯紀錄

#### Scenario: Branch protection verified via alternative when API returns 403
- **GIVEN** `gh api` 查詢 branch protection 因 GitHub plan 限制回應 403
- **WHEN** 維運者改以 UI 檢視、rulesets endpoint 或 ruleset export 驗證 `main` 的保護設定
- **THEN** 驗證程序與結果被記入 `docs/deployment.md`，且不阻擋 release 流程

### Requirement: E2E Gate Trigger Scope
E2E workflow(`e2e.yml`)SHALL 僅由 Pull Request(目標 `main` 或 `develop`)與
`workflow_dispatch` 觸發,SHALL NOT 保留 `push` 觸發。理由:release PR(release/vX→main)
的 E2E 已驗證與 merge 後 main HEAD 幾乎相同的內容,push→main 重跑屬冗餘;功能閘門由
PR→develop 承擔,release 閘門由 PR→main 承擔。PR E2E SHALL 驗證 GitHub 為該 PR
評估的合併結果;若日後 merge queue、合併後自動改寫或部署流程產生未經 PR 驗證的程式內容,
系統 SHALL 另提供 post-merge smoke 或等效閘門,不得默認此條件仍成立。

#### Scenario: Release PR runs E2E as the release gate
- **GIVEN** 一個 `release/vX.Y.Z` → `main` 的 Pull Request
- **WHEN** PR 建立或更新
- **THEN** E2E workflow 被觸發並作為 release 前的最後 E2E 防線

#### Scenario: Merge to main does not re-run E2E
- **GIVEN** 一個 release PR 通過全部檢查後被 merge 到 `main`
- **WHEN** merge commit 被 push 到 `main`
- **THEN** E2E workflow 不被觸發;若 merge commit 符合 `docker-build.yml` 的 branch
  `paths` 過濾,post-merge 驗證由其內部 reusable CI(lint / typecheck / unit /
  integration / build)提供;若僅修改文件而未符合 path filter,則不宣稱有 post-merge
  CI,且不因此重新啟用 E2E。

#### Scenario: Manual E2E run remains available
- **WHEN** 維運者以 `workflow_dispatch` 手動觸發 E2E workflow
- **THEN** E2E 完整執行,不受 branch 觸發規則限制


### Requirement: Framework Version Baseline
`web/package.json` SHALL為框架版本的唯一依據，目前為Next.js 16與React 19。`react`與`react-dom` SHALL精確鎖定相同版本，`@types/react`與`@types/react-dom` SHALL使用相同主版本；`next`與`eslint-config-next` SHALL使用相同主版本，ESLint SHALL滿足其peer range並使用Flat Config。React Compiler SHALL保持停用。

請求邊界 SHALL使用`proxy.ts`／`proxy`，SHALL NOT使用已棄用的`middleware`慣例；`next/image`的首屏圖片 SHALL使用`preload`而非`priority`。

NextAuth SHALL使用明確宣告支援目前Next.js與React主版本的v4；禁止peer override與`--legacy-peer-deps`。

`next dev`與`next build` SHALL預設使用Turbopack。只有已確認的不相容 MAY以`--webpack`退回；例外 SHALL記錄重現步驟、issue ID、owner、到期日及移除條件。

#### Scenario: React 19 critical interactions remain functional
- **GIVEN**React、Next.js或相關套件升級
- **WHEN**驗證RootLayout／ThemeProvider hydration、error boundary／global error、Suspense／streaming、Tiptap editor、image cropper、newsletter、登入／session與RBAC
- **THEN**互動與錯誤處理符合既有行為，且測試不只依賴`networkidle`，而以可操作狀態與行為assertions判定ready

#### Scenario: Dependency and lint baseline installs cleanly
- **GIVEN**`web/package.json`或lockfile變更
- **WHEN**從無`node_modules`的環境執行`npm ci`、完整`npm ls`與`npm run lint`
- **THEN**命令全部exit 0、無`ERESOLVE`／invalid peer，React／ReactDOM patch一致，既有lint rules與ignore範圍未遺失

#### Scenario: Proxy preserves the existing request boundary
- **GIVEN**`proxy.ts`匯出`proxy`與matcher
- **WHEN**執行matcher、匿名`/admin`導向、受保護API、登入、RBAC allow／deny與rate-limit測試
- **THEN**所有既有安全與路由行為保持不變，且runtime不依賴deprecated middleware慣例

#### Scenario: All quality gates pass on the verified implementation
- **GIVEN**框架升級與必要的相容性修正已完成並形成`VERIFIED_SHA`
- **WHEN**該SHA的lint、typecheck、unit、PostgreSQL integration、production build與E2E workflows執行
- **THEN**所有required jobs成功，沒有未核准skipped／cancelled步驟，並保存run URLs與結論

#### Scenario: Development server uses Turbopack
- **GIVEN**dev script未包含`--webpack`
- **WHEN**執行`npm run dev`並保存啟動輸出後，對首頁、文章頁與`/admin`執行smoke
- **THEN**啟動輸出確認使用Turbopack且所有smoke通過

#### Scenario: Standalone production artifact preserves critical behavior
- **GIVEN**production build成功並產出`.next/standalone`；未啟用受治理fallback時使用Turbopack
- **WHEN**直接啟動該artifact並測試首頁、DB-backed文章頁、anonymous admin redirect、登入、session與RBAC allow／deny
- **THEN**HTTP、DB、authentication與authorization行為全部通過，目標不是`next dev`或Docker image

#### Scenario: Webpack fallback is a governed exception
- **GIVEN**Turbopack遇到可重現且已確認的不相容
- **WHEN**production build暫時改用`next build --webpack`
- **THEN**重現步驟、issue ID、owner、到期日及移除條件已記錄，其餘gate與Webpack standalone smoke全數通過；此時Turbopack production build不作為完成條件

### Requirement: Release Artifact Promotion and Production Deployment
必要修正與隔離驗證harness SHALL先形成candidate implementation commit及`VERIFIED_SHA`。Release tag SHALL dereference並記錄resolved commit SHA與tree SHA；其tree須等於`VERIFIED_SHA^{tree}`，否則最終release commit成為新的`VERIFIED_SHA`並重跑gates。OCI revision SHALL等於resolved release commit SHA，GHCR image SHALL記錄immutable RepoDigest。Production MAY沿用immutable `BLOG_IMAGE_TAG`介面，但`deploy.sh` SHALL在停掉舊服務前驗證pull後RepoDigest等於manifest核准值。

正式主機 SHALL採受治理的維護時段停機部署，不宣稱blue-green、canary或zero-downtime。部署前 SHALL記錄maintenance owner／window／最大停機時間、previous digest、DB backup timestamp、Prisma zero-schema-delta與migration status，以及production compose、deploy script、nginx與env schema fingerprints。Required／conditional env matrix SHALL區分build-time與runtime，只記錄key存在、來源及fingerprint，不得保存secret值。

Production preflight、backup、deploy、正式smoke、observation及rollback SHALL由verification manifest指定且具production權限的named owner執行，證據 SHALL保存於指定PR attachment或外部release record。若owner、權限、maintenance window或證據位置未就緒，change SHALL保持incomplete／blocked；repo-local或production-like驗證 SHALL NOT替代正式上線gate。

部署後 SHALL透過正式nginx／TLS網域執行production smoke並觀察至少15分鐘。觀察期內container SHALL維持healthy且restart count不得增加；規格smoke requests SHALL無5xx、auth／session failure或DB error；所有關鍵probes SHALL持續成功。任何違反即為rollback threshold，由指定owner於目標RTO內回切。未完成觀察 SHALL NOT宣布部署成功。

#### Scenario: Final GHCR digest is the verified release artifact
- **GIVEN**release tag已dereference，resolved commit SHA與tree SHA已記錄，且release build secrets contract通過
- **WHEN**CI建置並push GHCR image
- **THEN**release tree等於verified tree、OCI revision等於resolved commit SHA，manifest另記tag object SHA、build-time env fingerprints及RepoDigest；production tag pull後解析為同一RepoDigest

#### Scenario: Docker verification is isolated and reproducible
- **GIVEN**使用專用compose override移除固定container names／host port衝突、獨立project、`VERIFIED_SHA`衍生tag及非秘密測試env
- **WHEN**建置並啟動PostgreSQL與blog、套用migration、輪詢health並執行container smoke
- **THEN**image digest、compose status、health與smoke成功，失敗時保存redacted logs，完成後清理isolated volumes與network

#### Scenario: Manual Docker evidence is a governed exception
- **GIVEN**平台限制經release owner記錄並核准，無法建立PR required Docker job
- **WHEN**具名operator對`VERIFIED_SHA`執行版本化隔離harness
- **THEN**manifest保存核准人、原因、owner、完整命令、harness hash、時間、digest與結果；例外只適用本change且不得取代production rollout gate

#### Scenario: Production rollout waits for authorized evidence path
- **GIVEN**正式GHCR digest已通過production-like驗證
- **WHEN**尚未指定具production權限的owner、maintenance window或external release record位置
- **THEN**change保持incomplete／blocked，不執行正式部署，也不以repo-local證據宣告上線

#### Scenario: Production preflight rejects drift or unsafe state
- **GIVEN**正式GHCR RepoDigest已驗證且maintenance window已核准
- **WHEN**部署前比對production bundle fingerprints、env matrix、DB backup、migration status、zero schema delta、previous digest，並確認pull後RepoDigest等於核准值
- **THEN**全部一致才可執行`deploy.sh`；任何缺漏、漂移或非預期migration SHALL中止部署

#### Scenario: Production deployment passes formal smoke
- **GIVEN**已驗證digest於維護時段部署並完成migration及container health
- **WHEN**透過正式HTTPS網域測試首頁、DB-backed文章、anonymous admin redirect、登入／session、RBAC allow／deny及啟用中的newsletter／storage契約
- **THEN**所有critical probes成功，未通過時立即依previous digest rollback

#### Scenario: Post-deploy observation determines completion
- **GIVEN**正式網域smoke已通過
- **WHEN**至少15分鐘觀察health、restart、5xx、auth／session、DB狀態與關鍵probe
- **THEN**container持續healthy且無新增restart，規格smoke無5xx／auth／session／DB error並持續成功才宣布完成；任一違反即由owner於目標RTO內回切previous digest並重驗smoke

#### Scenario: Previous image remains compatible with production-like state
- **GIVEN**previous immutable digest、production-like DB snapshot、env schema及storage contract已保存
- **WHEN**啟動previous image並執行health、正式路由等價smoke與authentication／RBAC驗證
- **THEN**舊image相容部署後保留的DB／env／storage狀態，rollback命令與預期RTO已驗證

#### Scenario: Verification manifest is traceable without changing the target SHA
- **GIVEN**所有驗證均以`VERIFIED_SHA`及正式GHCR RepoDigest為目標
- **WHEN**建立CI artifact或PR attachment verification manifest
- **THEN**manifest記錄versions、lockfile hash、inventories、run URLs、digests、production bundle fingerprints、smoke、observation與rollback證據，且不提交回被驗證commit

### Requirement: Cross-Platform Dependency Installability

`web/package.json` 的 `dependencies` SHALL NOT 包含任何限定單一 `os`／`cpu` 的平台專屬
套件。rollup 等以 optional platform binary 分發的套件,其平台變體 SHALL 交由套件自身的
`optionalDependencies` 解析機制處理;若專案確有顯式宣告的必要,SHALL 置於
`optionalDependencies` 而非 `dependencies`,使 npm 在不符平台時略過而非以
`EBADPLATFORM` 中止。

理由:`dependencies` 中的平台專屬套件會讓 `npm ci` 在不符 `os`／`cpu` 的機器上必然失敗,
而 `npm ci` 是 RELEASE.md release candidate gate 的第一道指令。維護者被迫跳過該步驟,或
改以 `npm install --force` 繞過——後者會重寫 `package-lock.json`,在 release branch 上
破壞「`web/package.json` 與 `web/package-lock.json` 根 package version 一致」的發布前置條件。

`package-lock.json` 的根層 `packages[""]` SHALL NOT 列入任何平台專屬套件,使 lockfile 內容
不隨安裝機器的 `os`／`cpu` 而異。此不變式 SHALL 以「在非 CI 平台執行寫入式安裝
(`npm install`)後 lockfile 無 diff」驗證;`npm ci` 依設計從不寫入 lockfile,SHALL NOT
被用於驗證此項。

#### Scenario: npm ci succeeds on a non-linux-x64 maintainer machine

- **GIVEN** 一台 darwin-arm64 開發機
- **WHEN** 維護者於 `web/` 執行 `npm ci`
- **THEN** 安裝完成且結束碼為 0,不出現 `EBADPLATFORM` 或 `notsup` 錯誤

#### Scenario: npm ci still succeeds on the CI runner

- **GIVEN** CI 的 ubuntu-x64 runner
- **WHEN** workflow 執行 `npm ci`
- **THEN** 安裝完成,且後續 lint／typecheck／unit／build 步驟的行為與變更前一致

#### Scenario: Lockfile does not drift across platforms

- **GIVEN** 一台非 CI 平台的機器(如 darwin-arm64)與 CI 產生的 `web/package-lock.json`
- **WHEN** 於該機器執行寫入式安裝 `npm install`
- **THEN** `git diff web/package-lock.json` 無輸出,證明 lockfile 不含平台專屬的根層條目

#### Scenario: Release candidate gate runs without documented exceptions

- **WHEN** 維護者依 RELEASE.md「Release 流程」第 3 步逐行執行 release candidate gate
- **THEN** 每一行指令皆可實際執行,發布紀錄中不需要記載「`npm ci` 因平台限制跳過」之類的例外

### Requirement: Actions Quota Exhaustion Attribution and Recovery

當 GitHub Actions 因帳務或用量上限而拒絕啟動 job 時,該失敗 SHALL 能被明確歸因於帳戶層級
成因,而非誤判為程式或設定缺陷。此類失敗的特徵為 job 以零 step、極短耗時結束,且
`conclusion` 為 `failure`;`gh run view --log-failed` 對此類失敗取不到任何內容,實際成因
僅存在於 check-run annotation。

額度耗盡導致 `docker-build.yml` 未啟動時,維運者 SHALL 在額度恢復後直接重跑該 run 完成
發布,SHALL NOT 刪除並重建 tag——前提是 tag 指向的 commit 已包含當前的
`docker-build.yml`(既有的 tag/workflow commit 一致性要求)。理由:tag 一經推送即為不可變
的發布事實,而重跑既有 run 即可補齊映像,不需要、也不允許以移動或重寫 tag 的方式補救。

在對應的 GHCR 映像產出前,該版本 SHALL NOT 被部署至正式環境,即使 tag 已存在於遠端。

#### Scenario: Quota-blocked job is attributable to billing

- **GIVEN** 一個 job 以零 step、數秒內結束且 `conclusion` 為 `failure`
- **WHEN** 維運者查閱該 job 的 check-run annotation
- **THEN** 取得帳務或用量上限的成因訊息,並據此排除程式缺陷的可能

#### Scenario: Release resumes by rerun without retagging

- **GIVEN** tag `vX.Y.Z` 已推送,但其 `docker-build.yml` run 因額度不足而未啟動
- **WHEN** 額度恢復後維運者重跑該 run
- **THEN** 映像正常建置並推送至 GHCR,且 tag 維持指向原本的 release commit,未被刪除或重建

#### Scenario: Tag without a built image does not reach production

- **GIVEN** tag `vX.Y.Z` 已存在於遠端,但對應的 GHCR 映像尚未產出
- **WHEN** 維運者評估是否可執行正式環境部署
- **THEN** 部署不被執行,直到該版本映像建置完成並可拉取
