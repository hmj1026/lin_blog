## Why

Newsletter 需要在寄信服務尚未建立時繼續接受具期限的待確認申請，並在日後由管理員以可預覽、可控且可恢復的方式補寄確認信。既有主規格仍描述立即保存姓名與回應後 best-effort 寄送，無法作為目前持久化工作、近期測試門檻及補寄批次的規範來源。

## What Changes

- 將公開收集與外部寄信拆成獨立開關；寄信未就緒時仍保存新版延後確認申請，不簽 token、不建立工作、不呼叫 provider。
- 保存每輪來源、聲明、期限及初次寄送證據；舊資料不追溯取得補寄資格，重提、暫停及重試不延長期限。
- 以 PostgreSQL 持久化服務信工作，共用 lease、UTC 配額、provider 速率、穩定 idempotency key、有限重試及結果不明核對。
- 加入固定管理者測試與相同配置 24 小時 readiness，並提供只讀預覽、冪等批次開始、暫停、恢復、取消與 aggregate 進度。
- 補寄只涵蓋伺服器快照中的合格當輪，受補寄日預算及全站日／月預算限制；即時服務信優先。
- 同步 API、ADR、設定精靈、部署與維運文件，明確保留外部 staging、restore、DNS 及正式部署的人工驗證界線。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `newsletter-subscriptions`: 將訂閱模型改為 Email-first double opt-in，新增延後收集、持久化可靠寄送、readiness、預覽與手動補寄控制契約。
- `project-documentation`: 新增寄信服務設定、staging 驗收、批次操作與正式切換的單一維運流程。

## Impact

- 資料庫新增每輪申請欄位、寄送工作、UTC 配額、worker 狀態、預覽及批次資料；migration 均為向前追加。
- Newsletter application、Prisma repositories、maintenance Cron、管理 API 與 `/admin/subscribers` 共同使用新的持久化流程。
- 部署需同步 image digest、Compose 環境映射、migration、Cron secret 與每五分鐘 scheduler；Resend、DNS、reCAPTCHA、信箱及真實收件仍由管理員於授權環境完成。
- 不新增寄信 SDK、Redis、獨立 worker、任意名單匯入或文章群發。
