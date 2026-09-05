## Context

Newsletter 已採 Email-first double opt-in，但舊設計把公開收集綁定寄信 runtime，並以回應後 best-effort 工作傳送確認信。這無法支援數月後才建立寄信服務、跨重啟重試、固定補寄範圍及管理員控制。本變更沿用 Next.js、PostgreSQL、Prisma 與既有 maintenance，且必須保持公開非列舉回應、URL fragment token、明確 POST、單一實例限流及 Clean Architecture 邊界。

## Goals / Non-Goals

**Goals:**

- 寄信未就緒時仍可安全收集有期限的待確認申請。
- 以持久化工作提供可恢復、可限額、可核對的確認與管理信傳輸。
- 由管理員先測試，再以固定預覽手動開始補寄並控制批次。
- 讓重疊 Cron、讀者重送、批次控制與 retention 在資料庫中保持一致。
- 清理個資與工作後只保留不可識別的配額及批次 aggregate。

**Non-Goals:**

- 不提供文章通知、行銷群發、任意名單、CSV 匯入／匯出或分群。
- 不保證收件、exactly-once 或 provider 超過冪等視窗後的安全重送。
- 不新增 Redis、獨立 worker、Email SDK、bounce／complaint webhook 或 tracking。
- 不由程式變更 prod、DNS、secret、排程或 provider 帳號。

## Decisions

### D1：每輪申請保存政策快照

`Subscriber` 維持 Email 唯一 aggregate，當輪保存 request id、`DEFERRED`／`ONLINE` 來源、聲明版本、30–365 天政策、絕對期限、首次 provider 接受時間及初次寄送工作證據。相同 PENDING 重提不刷新期限；UNSUBSCRIBED 重新申請建立新輪，CONFIRMED 不降級。legacy 不透過 schema 預設回填新版資格。

這比只看目前設定更能證明讀者當時看到的承諾，也避免工作中繼資料清理後同輪重新取得初次補寄資格。

### D2：申請與必要工作在同一交易保存

寄信就緒的新線上申請與唯一初次工作原子保存；延後申請不建工作、不簽 token。所有 HTTP 傳輸只由 maintenance 呼叫的 dispatcher 執行。工作保存穩定 idempotency key、狀態、attempt、lease、配置與 payload 指紋、重建 token 所需的非明文中繼資料及配額預留。

相較 `after()`，持久化工作能跨重啟續辦；代價是需明確處理 lease、結果不明與清理競爭。

### D3：單一 worker 鎖協調開始傳輸、配額、控制與清理

全域 worker row 序列化領取、UTC 配額及 provider 呼叫間隔。領取與清理先取共同 state；Subscriber mutation 依 subscriber → job 取得鎖，批次控制依 state → subscriber → job → batch。配置關閉只在短交易中取得 setting／batch 協調鎖並提交，之後才於交易外等待 SENDING，不能持有 batch 鎖再反向等待 subscriber。工作轉為 `SENDING` 並提交後才呼叫 provider；送前再次檢查 lease、時間及批次剩餘 24 小時資格，已知未送時原子撤回憑證與新增配額。

批次進度更新不以 UPDATE trigger 反向鎖 batch；即時進度由 live jobs 聚合，DELETE trigger 只把被清理工作的結果累加到無個資 aggregate。

### D4：結果不明保守處理

暫時錯誤依 5 分鐘、30 分鐘、2 小時退避，最多四次 attempt；429 同時遵守 Retry-After，401／403 暫停配置。可能已接受的工作保留配額，以相同 key、payload、token 與配置在首次 attempt 後 23 小時內重試。超窗或無法重建時停止自動重試並要求逐筆核對；人工結案不標成送達或 CONFIRMED。

### D5：readiness 綁定目前配置

管理者測試收件人固定由 `NEWSLETTER_TEST_EMAIL` 提供，request 不接受地址。測試工作共用 dispatcher、速率及配額。開始／恢復要求寄信開啟、設定完整，以及相同配置與模板指紋在最近 24 小時內有 provider 接受證據。執行中批次不因時間自然經過每天失效；配置指紋變更則在下一件工作前暫停。

### D6：預覽固定範圍，批次開始再縮減

預覽由 server 產生版本、截止、篩選條件與 30 分鐘 TTL，保存截止前合格的 subscriber／request 引用。它只計算六類 aggregate、readiness、UTC 預算及最低有額度日，不建工作。批次開始只接受 preview id，在同一交易重新鎖定並核對每輪；唯一 `previewId` 使雙擊返回同一批次。

工作建立後立即刪除 preview members；固定範圍已由 batch jobs 接手，header 繼續提供版本、截止與去重。截止後新申請不加入。

### D7：批次沿用原工作與既有安全操作

補寄 confirmation job 透過同一 enqueue 與 dispatcher，沒有第二個 sender。即時確認、管理與測試工作排序優先；補寄另受每日上限（預設 60）及全站日／月上限（80／2,400）。暫停／取消只阻止尚未開始工作，不改 Subscriber；在途信件完成。恢復重查 readiness、當輪與期限。安全重試沿用原工作，不提供全部換 key 重寄。

### D8：部署採可向前修正的兩段啟用

版本、image RepoDigest、Compose、migration 與主機設定必須對齊。先關閉公開入口、建立加密備份並完成 restore 演練，再套用 additive migrations及無寄信驗收；確認 Cron secret 與唯一 scheduler 後才安裝每五分鐘 maintenance。寄信服務另外完成 DNS、tracking、真實收件、Reply-To、reCAPTCHA 及管理者測試，再人工開始補寄。

回退舊 image 無法逆轉姓名清除與 consent 語意，故故障時關閉收集／寄信並以新 migration 或程式向前修正。

## Risks / Trade-offs

- **[Risk] Provider 接受與應用寫回之間中斷** → 標成 UNKNOWN、保留配額，只在原冪等視窗內重試並提供人工核對。
- **[Risk] 批次占滿免費額度** → 即時工作優先，補寄有獨立日上限並同時受全站日／月上限。
- **[Risk] 暫停數月造成申請過期** → 每次傳輸與恢復重查原期限，retention 不因批次暫停延後。
- **[Risk] 清理與控制互鎖** → 共用 state 鎖、固定鎖順序及受控交錯交易測試。
- **[Risk] 配置非空但不可寄信** → readiness 必須有同配置近期 provider 接受證據，仍需人工檢查實際收件與 Reply-To。
- **[Risk] 正式環境與歷史查核已過時** → 歷史文件標明查核日期；切換清單要求部署日重新核對，不把本機測試當 prod 證據。

## Migration Plan

1. 保持 `newsletterEmailEnabled=false`，重新核對 prod 版本、主機 Compose、database migration 狀態、scheduler、舊資料筆數及固定 legacy 日期。
2. 建立受限加密備份並於隔離資料庫驗證 restore、schema 與 aggregate checksum。
3. 選定 immutable image digest，同步該版本 Compose；先停止舊公開寫入，再套用 additive migrations。
4. 在無寄信設定下驗證首頁、文章、登入、後台、文章排程、申請、retention 與 Cron 錯誤隔離。
5. 依設定精靈準備 Resend、DNS、信箱、reCAPTCHA 與 secrets；將片段合併至既有完整環境檔後重建容器。
6. 在 staging／等效授權環境暫停 acquisition 並確認無其他可送工作，受控開啟寄信後只建立固定收件人的真實測試工作；驗證 HTML／plain text、tracking、收件與 Reply-To。production 必須另取得該環境同配置證據，才可讓寄信保持開啟、恢復 acquisition、產生預覽並人工開始補寄。
7. 若任一步驟失敗，關閉寄信及必要的收集入口，保留既有有效連結，以向前 migration／程式修正；不還原舊 consent 語意。

## Open Questions

- 正式 Resend 帳號方案、sending domain、mailboxes、DNS、tracking 與 reCAPTCHA allowlist 尚待管理員在授權環境確認。
- root crontab 與外部 scheduler 的唯一來源尚待部署日核對。
- 備份 restore、正式 migration、真實寄信與 prod 啟用未在本機執行。
