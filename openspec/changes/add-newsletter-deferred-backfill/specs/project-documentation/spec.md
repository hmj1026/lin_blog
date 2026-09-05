## ADDED Requirements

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
