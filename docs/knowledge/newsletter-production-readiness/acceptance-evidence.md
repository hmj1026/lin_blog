# Newsletter #58 驗收證據

- 驗收日期：2026-09-05。
- 程式基準：`feature/newsletter-consent-lifecycle`，#59–#65 對應 commit `89fcf2a`、`d761287`、`d21f9e8`、`a995139`、`fabe675`、`328e21c`、`172577f`。
- 執行邊界：本機與獨立 PostgreSQL、Playwright 受控 provider；未部署 staging／production、未 restore 外部備份、未呼叫真實 Resend、未寄真信。
- 操作 SSOT：[Newsletter lifecycle Runbook](../../runbooks/newsletter-consent-lifecycle.md)。本文件記錄行為證據與尚未取得的外部證據，不取代操作步驟。

## 父規格對照

| 能力 | 已交付行為 | 主要自動化證據 | 狀態 |
|---|---|---|---|
| 收集與寄信獨立控制 | `showNewsletter` 控制 acquisition；`newsletterEmailEnabled` 控制外部寄送。完全沒有 Resend／token secret 時，合法申請仍保存固定期限的延後輪次，不簽 token、不建工作、不呼叫 provider。 | `newsletter-no-email.spec.ts`、`newsletter.runtime.test.ts`、`newsletter.end-to-end.test.ts`、`newsletter.settings.integration.test.ts` | 本機已驗證 |
| 泛化回應與濫用防護 | 新／舊 Email 使用相同受理語意；CAPTCHA、來源限流與 DB 失敗不因無寄信模式而略過。response／log 不輸出 Email、token、provider payload 或 message id。 | `newsletter-subscribe.route.security.test.ts`、`newsletter-subscribe.route.observability.test.ts`、`newsletter.captcha.test.ts`、`newsletter.use-cases.test.ts` | 本機已驗證 |
| 保存政策 | 延後輪次快照 30–365 天政策與絕對期限；重複申請不延長。legacy／一般輪次 30 天；首次 provider 可能接受後至多 30 天並取較早期限。 | `newsletter.request-policy.test.ts`、`newsletter.maintenance.integration.test.ts`、`newsletter.subscriber-write.repository.test.ts` | 本機已驗證 |
| Legacy 相容 | additive／nullable migration 固定 legacy `requestedAt=2026-09-05T00:00:00Z`、清除姓名、不確認、不建立補寄資格；`20261222000000_restart_legacy_newsletter_retention` 於套用當下重新起算 30 天，`20261222010000_hold_legacy_newsletter_retention` 再暫緩至寄信就緒才起算；新舊 schema 的切換契約由 migration integration 覆蓋。 | `newsletter.migration-compatibility.test.ts`、`newsletter.subscriber-schema.test.ts`、`newsletter.prisma-schema.contract.test.ts` | 本機已驗證；目標 DB 未套用 |
| 持久化可靠寄送 | 訂閱 mutation 與必要工作原子保存；公開 HTTP 不等待 provider。單一 dispatcher 採 DB lease、每次送前重查狀態，程序重啟與重疊 Cron 不重複領取。 | `newsletter.delivery.integration.test.ts`、`newsletter.maintenance.integration.test.ts`、`newsletter.end-to-end.test.ts` | 獨立 DB／受控 provider 已驗證 |
| Readiness 與測試信 | ADMIN-only configure／send 權限；固定 `NEWSLETTER_TEST_EMAIL`；設定 fingerprint 綁定最近 24 小時 provider accepted 證據。秘密只回傳缺少的 key 名稱。 | `newsletter.admin-delivery.integration.test.ts`、`newsletter-test.route.test.ts`、`admin-subscribers.spec.ts` | 受控 provider 已驗證；真實收件未驗證 |
| 本地額度 | UTC 日 80、月 2,400、補寄日 60 預設值；DB 原子預留，UNKNOWN 保守佔用，同一工作重試不重複消耗。即時服務信優先於補寄。 | `newsletter.delivery.integration.test.ts`、`newsletter.backfill-batch.integration.test.ts`、`newsletter.admin-delivery.integration.test.ts` | 獨立 DB 已驗證；實際 Resend 帳號額度未驗證 |
| 安全重試 | 暫時錯誤採 5 分鐘／30 分鐘／2 小時，最多 4 attempts；429 遵守 Retry-After，401／403 暫停配置，僅管理者測試可探測，被接受後恢復。同 key／payload 只在 23 小時安全窗內重試，逾期或變更轉核對。 | `newsletter.retry.integration.test.ts`、`newsletter.resend-adapter.test.ts`、`newsletter-recovery.route.test.ts` | 受控 provider 已驗證 |
| 結果不明 | timeout、lease 回收及 provider accepted 後 DB 中斷保留 UNKNOWN；核對結案不偽裝送達／接受／確認，也不釋放保守額度。 | `newsletter.retry.integration.test.ts`、`newsletter.delivery.integration.test.ts`、`newsletter-recovery-client.test.tsx` | 獨立 DB／受控 provider 已驗證 |
| 補寄預覽 | 伺服器固定截止與候選；六類 aggregate、至少剩餘 24 小時、30 分鐘效期、UTC 預算與最低有額度日。預覽不簽 token、不寄信、不耗額度。 | `newsletter.backfill-preview.integration.test.ts`、`newsletter-preview.route.test.ts`、`newsletter-backfill-preview-client.test.tsx` | 獨立 DB 已驗證 |
| 手動補寄批次 | 開始冪等、開始時重查、截止後資料不加入；暫停／恢復／取消與配置變更協調。在途不可撤回；預覽成員在建立工作後移除，長期只留 aggregate。 | `newsletter.backfill-batch.integration.test.ts`、`newsletter-batch.route.test.ts`、`newsletter-backfill-batch-client.test.tsx`、`admin-subscribers.spec.ts` | 獨立 DB／受控 provider 已驗證 |
| RBAC 與稽核 | view、configure、send 分離；新增敏感權限預設僅 ADMIN；mutation 需同源並由 session 取得 actor。 | `newsletter.settings.integration.test.ts`、`newsletter.admin-delivery.integration.test.ts`、各 admin route unit tests | 本機已驗證 |
| 個資最小化與清理 | 未確認不收文章通知；預覽不回傳收件人；Subscriber 到期連帶移除可識別工作，完成工作最多 30 天；批次保留 aggregate。 | `newsletter.subscriber-retention.repository.test.ts`、`newsletter.backfill-batch.integration.test.ts`、`privacy-page.test.tsx` | 獨立 DB 已驗證 |
| Maintenance 隔離 | 排程文章、audit、訂閱／憑證／工作／預覽清理及 dispatcher 彼此隔離；任一失敗回 500 與固定失敗代號，最近成功與 aggregate 可觀測。 | `maintenance.orchestrator.test.ts`、`cron-publish-scheduled.test.ts`、`newsletter.maintenance.integration.test.ts` | 本機／獨立 DB 已驗證；真實 scheduler 未驗證 |

## 端到端情境

| 情境 | 證據 | 結果與限制 |
|---|---|---|
| 無寄信主站、登入、後台與申請 | `playwright.newsletter-no-email.config.ts` 執行 `newsletter-no-email.spec.ts`，另由主要 Playwright suite 覆蓋登入、文章與管理頁 | 沒有 Resend／token secret；受控瀏覽器已通過 |
| 讀者 double opt-in | `newsletter-subscribe.spec.ts` 與 `newsletter.end-to-end.test.ts` | 申請、工作、明確確認、管理信、取消及重新申請；信件由受控 provider 捕捉 |
| 管理者 readiness、測試、預覽與批次 | `admin-subscribers.spec.ts` 與三組 admin／backfill integration suites | 固定測試收件人、近期證據、預覽、開始、暫停、恢復、取消及進度；未寄真信 |
| Provider 故障與恢復 | `newsletter.retry.integration.test.ts`、`newsletter.delivery.integration.test.ts` | 429、401／403、timeout、UNKNOWN、lease、配置變更、retry window 與人工結案由受控 adapter 驗證 |
| Cron 停滯與過期 | `newsletter-backfill-batch-client.test.tsx` 的 component stale 狀態、maintenance／retry／backfill integration 的共同 clock | UI stale 提示由 component test 驗證；工作／token／申請／preview 過期及 23／24 小時邊界由 integration test 驗證；主機 cron 尚未安裝驗證 |
| 配額競爭 | `newsletter.delivery.integration.test.ts`、`newsletter.backfill-batch.integration.test.ts` | 重疊 Cron、剩餘兩個名額、即時工作優先、日／月／補寄日原子限制由真實 PostgreSQL 驗證 |

## 發行檢查與外部證據

本次 release gates 實際結果如下。DB-backed 測試及最終 build 都使用已套用 migrations 的獨立 `lin_blog_test`；Playwright provider 由本機 capture adapter 控制。

| 檢查 | 結果 |
|---|---|
| `npm run test` | 184 files、1,664 tests 通過 |
| `npm run test:integration` | 18 files、114 tests 通過；真實 PostgreSQL |
| `npm run test:e2e` | 118 tests 通過；單 worker、零 retry、受控 provider |
| `npm run test:e2e -- --config=playwright.newsletter-no-email.config.ts` | 3 tests 通過；無 Resend／token secret |
| `npm run check` | ESLint 與 TypeScript 通過，無 warning／error |
| `npm run build` | 以獨立測試 DB 完成 production compile、typecheck 與 20 個 static pages |
| `bash -n scripts/setup-newsletter.sh` | 通過 |
| `shellcheck scripts/setup-newsletter.sh` | 執行環境未安裝 ShellCheck；未宣稱通過，改由 Bash 語法與 wizard 契約測試覆蓋本次變更 |
| `openspec validate add-newsletter-deferred-backfill --strict` | 通過；4/4 artifacts complete |

完整驗收也修正三項原有測試基礎問題：lease 競爭測試不再依 2026-09-05 當天牆鐘；本機 Playwright 不再沿用開發 DB，並在獨立 DB 做冪等 seed；舊 discovery setup 補上 #59 要求的同源 header，鍵盤順序納入同意說明連結。

以下項目刻意維持 **未驗證**。它們需要目標環境權限、實際帳號或真人收件結果；本機測試不能把狀態改成完成：

- Resend 帳號當下免費方案／剩餘額度與實際 API key 權限。
- `news.linstar.win` 的 DKIM、SPF、DMARC、sending domain 驗證與 tracking 關閉。
- 固定測試信箱的實際收件、垃圾信檢查及 Reply-To 回覆。
- staging 的加密備份、獨立 restore、migration、maintenance、provider failure 與完整瀏覽器驗收。
- production image digest、主機 Compose／image diff、備份 restore 證據、舊入口停寫及 schema 相容切換。
- production `CRON_SECRET`、root crontab／`/etc/cron.d`／systemd／外部 scheduler 的唯一呼叫者核對與兩輪準時執行。
- production migration、maintenance 呼叫、寄信啟用、預覽、批次開始、真實寄信與任何資料 mutation。

取得外部證據時，依 Runbook 第 8 節附上環境、UTC 時間、操作者、版本／digest 與不含 PII 的結果；未取得前不得宣稱 Newsletter 已在該環境上線。
