# project-documentation Specification

## Purpose
定義專案文件完整性的需求，涵蓋環境變數範例（`web/.env.example` 與 Zod schema 對齊）、OpenSpec 規格 Purpose 完整性（無 `TBD` 佔位）、公開 API 端點文件（`docs/api.md`）與貢獻指南（`CONTRIBUTING.md`），確保開發者與貢獻者能依循一致且與程式碼同步的文件進行開發。
## Requirements
### Requirement: Environment Variable Example File
專案 SHALL 提供 `web/.env.example`，列舉所有必要與選用的環境變數（含名稱與用途註解），且其涵蓋範圍與 `web/src/env.ts`／`env.public.ts`／`env.auth.ts` 的 Zod schema 保持一致。

#### Scenario: Example file enumerates all validated variables
- **GIVEN** 伺服器端環境變數由 `env.ts` 的 Zod schema 驗證
- **WHEN** 開發者檢視 `web/.env.example`
- **THEN** schema 中所有必要變數皆在範例檔中出現，且標示為必要或選用

#### Scenario: New required variable is reflected in example
- **GIVEN** 有新的必要環境變數被加入 Zod schema（例如 `CRON_SECRET`、storage 相關變數）
- **WHEN** 該變更完成
- **THEN** `web/.env.example` 同步新增對應條目

### Requirement: Specification Purpose Completeness
所有 `openspec/specs/*/spec.md` SHALL 具備非 `TBD` 的 Purpose 描述，說明該 capability 的職責範圍。

#### Scenario: No spec retains a TBD purpose
- **WHEN** 檢視 `openspec/specs/` 下任一 capability 的 `spec.md`
- **THEN** 其 Purpose 區塊為具體描述，且不含 `TBD` 佔位字樣

### Requirement: Public API Endpoint Documentation
專案 SHALL 提供 `docs/api.md`，記錄所有公開 API 端點，包含路徑、方法、所需權限、請求／回應格式。

#### Scenario: Documented endpoint set matches implemented routes
- **GIVEN** `web/src/app/api/` 下的公開路由
- **WHEN** 開發者查閱 `docs/api.md`
- **THEN** 每個公開端點皆有對應條目，載明方法、權限需求與請求／回應格式

### Requirement: Contribution Guide
專案 SHALL 提供 `CONTRIBUTING.md`，說明開發流程、分支與 PR 規範、commit 訊息規範。

#### Scenario: Contributor can follow documented workflow
- **WHEN** 新貢獻者開啟 `CONTRIBUTING.md`
- **THEN** 文件載明本機開發流程、PR 提交規範與 commit 訊息慣例，且文件間連結有效

### Requirement: Deployment Documentation Accuracy
`docs/deployment.md` 與 `RELEASE.md` 的 CI/CD 章節 SHALL 與 `.github/workflows/` 的實際 workflow 觸發器一致：每個 workflow 的觸發事件與分支過濾 SHALL 如實描述，停用中的 workflow（如 `cd.yml`）SHALL 列出並標註停用狀態與原因。

`RELEASE.md`「CI 與合併閘門」SHALL 如實描述各事件觸發的 workflow 與主要驗證，且 SHALL NOT 記載已不存在的 Node 版本矩陣；Node 主版本以 `web/.nvmrc` 為準。
修改 `ci.yml` 或 `e2e.yml` 的 job 名稱時，`RELEASE.md`、`docs/deployment.md` 與 `main` 的 Ruleset 必要檢查 SHALL 一併檢查，避免必要檢查指向不再產生的名稱，使 PR 無法合併。

#### Scenario: Documented triggers match workflow definitions
- **WHEN** 讀者比對 `docs/deployment.md` 的 CI/CD 觸發表與 `.github/workflows/*.yml` 的 `on:` 定義
- **THEN** 兩者一致（含 CI 無 `push:[main]`、E2E 的實際觸發事件），無過時描述

#### Scenario: Disabled workflow is documented with status
- **GIVEN** `cd.yml` 處於停用狀態
- **WHEN** 讀者查閱 `docs/deployment.md` 的 workflow 清單
- **THEN** `cd.yml` 被列出且明確標註停用狀態、停用方式與重啟前置條件

#### Scenario: Release guide reflects the actual CI gate
- **GIVEN** CI 以 `web/.nvmrc` 的單一 Node 版本執行
- **WHEN** 讀者查閱 `RELEASE.md`「CI 與合併閘門」
- **THEN** PR → `main` 與 PR → `develop` 的驗證內容與 workflow 一致，且不出現 Node 版本矩陣

#### Scenario: Renaming a job triggers a coordinated review
- **GIVEN** 一項變更修改了必要檢查對應的 job 名稱
- **WHEN** 該變更準備合併
- **THEN** 文件敘述已同步更新，且 Ruleset 的必要檢查已確認指向實際存在的名稱

### Requirement: Newsletter Setup And Cutover Documentation
專案 SHALL 提供單一可操作的 Newsletter 服務設定與生命週期 Runbook，涵蓋 Resend 方案與額度、sending domain、DKIM／SPF／DMARC、關閉 tracking、有人監看的 From／Reply-To／privacy／test 信箱、secret、reCAPTCHA、build-time／runtime／Compose 映射、Cron、管理者測試、預覽與手動補寄。設定精靈 SHALL 只產生可合併的受保護片段，不覆蓋完整 prod 環境檔，不執行 migration、部署、啟用或寄信。

正式切換清單 SHALL 要求 immutable image digest、主機 Compose 差異、加密備份與 restore 演練、legacy 固定 migration 日期、停止舊入口、schema 相容性、Cron secret 與唯一 scheduler、無寄信驗收、真實收件及 forward-fix。歷史查核 SHALL 標示日期與已過時行為；未授權的外部驗證不得標成已完成。

#### Scenario: Operator prepares settings without changing production
- **WHEN** 管理員執行設定精靈
- **THEN** 精靈逐步取得並驗證必要值，寫入 Git 忽略且權限受限的設定片段，並明示未部署、未 migration、未寄信、未啟用

#### Scenario: Cutover evidence separates local and external validation
- **WHEN** 維運者檢視上線準備清單
- **THEN** 文件分別列出已由本機受控測試證明的行為，以及仍需於 staging／prod 完成的 DNS、restore、真實寄信、收件、Reply-To、scheduler 與啟用項目

#### Scenario: Historical readiness notes do not override current behavior
- **GIVEN** 舊查核描述 best-effort 寄信或缺設定時拒絕收集
- **WHEN** 讀者查閱該文件
- **THEN** 文件明示其為查核當時的歷史現況，並導向目前 Runbook 與 OpenSpec 契約

### Requirement: Release Guide Covers Quota Precondition and Failure Diagnosis

`RELEASE.md` 的「Release 前置條件」SHALL 納入 GitHub Actions 額度可用性確認，且該項 SHALL 位於推送 `vX.Y.Z` tag 之前。理由：tag 一經推送即為不可變的發布事實，但 `docker-build.yml` 若因額度不足而未啟動，將產生「tag 已存在於遠端、對應 GHCR 映像卻不存在」的半完成狀態，該狀態下依既有規範既不可部署、也不得以移動或重寫 tag 補救。

`RELEASE.md` 的「回滾與失敗處理」章節 SHALL 記載額度耗盡的失敗形態與判讀方式：症狀為 job 以零 step、數秒內結束且 `conclusion` 為 `failure`，且 SHALL 明確指出 `gh run view --log-failed` 對此類失敗取不到內容、成因僅能由 check-run annotation 取得。該章節 SHALL 一併載明額度恢復後以重跑既有 run 完成發布的復原路徑。

#### Scenario: Quota availability is verified before tagging
- **GIVEN** 一次即將進行的 release
- **WHEN** 維護者逐項執行 `RELEASE.md` 的「Release 前置條件」檢查
- **THEN** 清單中包含 Actions 額度可用性確認，且該確認排序於推送 `vX.Y.Z` tag 之前

#### Scenario: Maintainer can diagnose a zero-step failure from the guide alone
- **GIVEN** 一個 job 以零 step、數秒內結束且 `conclusion` 為 `failure`
- **WHEN** 維運者查閱 `RELEASE.md` 的「回滾與失敗處理」章節
- **THEN** 文件載明該症狀對應帳務或用量上限，並指引改由 check-run annotation 取得成因，而非繼續排查程式缺陷

#### Scenario: Recovery path avoids retagging
- **GIVEN** tag 已推送但映像因額度不足而未產出
- **WHEN** 維運者依 `RELEASE.md` 尋找復原方式
- **THEN** 文件指引重跑既有 run，且明確排除刪除或重建 tag 的做法
