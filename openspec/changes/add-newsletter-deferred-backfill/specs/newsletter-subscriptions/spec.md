## MODIFIED Requirements

### Requirement: Persistent Newsletter Subscription
系統 SHALL 以正規化 Email 唯一的 `Subscriber` aggregate 保存 `PENDING → CONFIRMED → UNSUBSCRIBED` 目前狀態。公開申請只要求 Email；姓名 SHALL 只在持有效 confirmation token 的明確確認時選填。每輪申請 SHALL 保存 server 產生的識別、來源、聲明版本、當時保存政策與絕對期限；不得保存 CAPTCHA token、secret、原始 IP 或任意 client 名單。

#### Scenario: Valid Email-only request is persisted pending
- **GIVEN** 訪客提供有效 Email 並通過 CAPTCHA 與限流
- **WHEN** 訪客送出訂閱申請
- **THEN** 系統保存正規化 Email 唯一的 PENDING 當輪申請並回傳泛化接受結果

#### Scenario: Name is accepted only at explicit confirmation
- **GIVEN** PENDING 申請具有有效 confirmation token
- **WHEN** 讀者明確 POST 確認並提供選填姓名
- **THEN** 系統轉為 CONFIRMED 並保存姓名；申請表不得預先收集姓名

#### Scenario: Legacy rows do not acquire deferred eligibility
- **GIVEN** migration 前的舊資料沒有新版延後來源與聲明
- **WHEN** 系統套用 additive migration 或管理員開啟寄信
- **THEN** 舊資料不因 schema 預設取得補寄資格，也不自動變成 CONFIRMED

### Requirement: Idempotent And Non-Enumerating Subscription Response
系統 SHALL 對通過前置檢查的新 Email、PENDING、CONFIRMED 與 UNSUBSCRIBED 回傳相同 `202` 與泛化訊息。CONFIRMED 不得降級；同輪 PENDING 重提不得刷新期限；UNSUBSCRIBED 的新申請 SHALL 建立新 PENDING 輪次並重新確認。寄送工作與公開回應 SHALL 解耦，不得透過狀態碼、訊息或同步 provider 時間揭露 Email 狀態。

#### Scenario: Existing states receive the generic response
- **WHEN** 新 Email 或任一既有狀態以有效 CAPTCHA 提交申請
- **THEN** 所有情形回傳相同泛化 `202`，不回傳 token、Email 存在性或個別寄送結果

#### Scenario: Repeated pending request preserves its deadline
- **GIVEN** Email 已有未過期的 PENDING 當輪
- **WHEN** 同一 Email 再次提出有效申請
- **THEN** 系統不刷新當輪起點、保存期限或初次寄送證據

#### Scenario: Unsubscribed reader must confirm again
- **GIVEN** Email 目前為 UNSUBSCRIBED
- **WHEN** 讀者重新提出有效申請
- **THEN** 系統建立新 PENDING 輪次且不直接恢復 CONFIRMED

## ADDED Requirements

### Requirement: Independent Collection And Email Controls
系統 SHALL 以 `showNewsletter` 控制公開收集，以預設關閉的 `newsletterEmailEnabled` 控制所有後續 Newsletter provider 呼叫。寄信關閉或設定缺漏時，合法訂閱仍 SHALL 保存為具新版延後聲明的 PENDING，不簽 token、不建立寄送工作、不呼叫 provider。有效既有 confirmation／management token SHALL 仍可使用。

#### Scenario: Collection works without transport configuration
- **GIVEN** 收集開啟，寄信關閉且 Resend、mailbox 與 token secret 未設定
- **WHEN** 訪客通過輸入、限流與 CAPTCHA
- **THEN** 系統保存 PENDING 延後申請，沒有 token、工作、配額或 provider 呼叫

#### Scenario: Email shutdown stops subsequent calls
- **GIVEN** 尚有待辦工作或授權批次
- **WHEN** 管理員關閉寄信
- **THEN** 系統不開始新的 provider 呼叫；已取得傳輸授權的在途信件依協調規則完成

### Requirement: Request Retention Snapshot
延後確認政策 SHALL 為 30–365 天整數，預設 180 天，且只適用新輪次。client 顯示值只能縮短 server 政策。首次 confirmation 工作可能被 provider 接受後，當輪截止 SHALL 取原期限與首次可能接受後 30 天的較早者；重提、重試、暫停及配置改變不得延長。到期 PENDING 與其相依工作 SHALL 由有界 maintenance 清理。

#### Scenario: Existing round keeps its original policy
- **GIVEN** 管理員在 PENDING 當輪建立後修改保存天數
- **WHEN** 同一 Email 重提或批次暫停後恢復
- **THEN** 當輪仍採建立時的期限，不套用較長的新政策

#### Scenario: First possible acceptance shortens retention
- **GIVEN** confirmation 工作第一次可能被 provider 接受
- **WHEN** 系統計算當輪截止
- **THEN** 截止不晚於該時間後 30 天，且不晚於原始絕對期限

### Requirement: Durable Transactional Delivery
系統 SHALL 將新線上申請與必要確認工作於同一 PostgreSQL transaction 保存，並只透過單一 background dispatcher 傳輸。工作 SHALL 使用 lease、穩定 idempotency key、配置與 payload 指紋、UTC 原子配額及全域 provider 間隔；token 只在傳輸準備時簽發，資料庫不得保存明文 token、Email body 或重複收件地址。

#### Scenario: Restart resumes a queued job
- **GIVEN** 公開 API 已回傳且 queued job 已提交
- **WHEN** application process 在 provider 呼叫前重啟
- **THEN** 後續 maintenance 可取得原工作並使用其穩定識別傳輸

#### Scenario: Overlapping workers do not duplicate delivery
- **GIVEN** 兩個 maintenance 呼叫重疊
- **WHEN** 兩者嘗試取得同一工作與剩餘配額
- **THEN** lease 與交易鎖使至多一個呼叫開始該 attempt，且不超額預留

### Requirement: Bounded Retry And Uncertain Outcome Review
暫時失敗 SHALL 以 5 分鐘、30 分鐘、2 小時退避，最多四次 attempt，429 同時遵守 Retry-After，401／403 暫停目前配置。UNKNOWN SHALL 保守保留配額，且只在原 key、完全相同 payload、token、輪次與配置於首次 attempt 後 23 小時內重試。超窗或不安全時 SHALL 停止並要求逐筆核對；人工結案不得宣稱 provider 接受、送達或 CONFIRMED。

#### Scenario: Unknown result retries with the original message
- **GIVEN** provider 結果不明且所有安全條件仍有效
- **WHEN** 退避後 dispatcher 重試
- **THEN** 系統使用原 idempotency key 與相同 payload，不重複消耗邏輯寄件配額

#### Scenario: Unsafe retry remains for review
- **GIVEN** 結果不明已超過安全視窗或配置／token／輪次改變
- **WHEN** background 或管理員嘗試重試
- **THEN** 系統不建立新 key，停止自動重試並顯示需人工核對

### Requirement: Configuration-Bound Readiness Test
管理者測試 SHALL 只寄至 server 設定的固定 `NEWSLETTER_TEST_EMAIL`，共用 dispatcher、速率與配額。補寄開始及恢復 SHALL 要求 `subscribers:send`、寄信開啟、設定完整，且相同配置與模板指紋在最近 24 小時內有 provider 接受證據；provider 接受不得呈現為實際收件證明。

#### Scenario: Recent matching test authorizes a batch
- **GIVEN** 目前配置的測試工作在過去 24 小時內被 provider 接受
- **WHEN** 具 send 權限管理員開始或恢復批次
- **THEN** readiness 驗證通過，仍由開始交易重新核對快照與資格

#### Scenario: Configuration change invalidates evidence
- **GIVEN** From、Reply-To、secret、測試收件人或模板使配置指紋改變
- **WHEN** 管理員嘗試恢復舊配置批次
- **THEN** 系統要求目前配置重新測試，且執行中的舊批次於下一件工作前暫停

### Requirement: Server-Owned Backfill Preview
預覽 SHALL 由 server 產生版本、截止、篩選及有限 TTL，不接受 client Email 名單或截止時間。資格只包含新版 DEFERRED 聲明的 PENDING 當輪、未過期、剩餘至少 24 小時，且無初次寄送證據或待辦工作者。結果 SHALL 分別呈現合格、已處理、已確認／取消、過期、期限不足及 legacy aggregate，並顯示 readiness、UTC 剩餘預算與最低有額度日；預覽不得建工作、簽 token、消耗配額或呼叫 provider。

#### Scenario: Preview fixes the candidate scope
- **WHEN** 管理員產生預覽後有新申請建立
- **THEN** 讀取原預覽不加入新申請；開始時只可因狀態變化減少原候選

#### Scenario: Five hundred candidates require at least nine quota days
- **GIVEN** 500 筆合格申請且每日補寄上限為 60
- **WHEN** 顯示預覽估算
- **THEN** 系統顯示至少 9 個有額度日，並說明月額度、其他寄件及期限會影響且不保證日期

### Requirement: Idempotent Controlled Backfill Batch
具 `subscribers:send` 的管理員 SHALL 只能由有效 server preview 冪等建立持久化批次，保存操作者、規則與 aggregate；開始交易重新核對當輪，回傳實際納入與略過。批次工作 SHALL 沿用原 dispatcher，補寄每日預設最多 60 並受全站每日 80、每月 2,400 限制；即時 confirmation、management 與 test 優先。暫停／取消只阻止未開始工作，不修改 Subscriber；恢復重查 readiness、輪次與期限。在途信不可撤回，安全重試沿用原工作。

#### Scenario: Concurrent starts create one batch and initial job per round
- **GIVEN** 同一預覽被雙擊開始且讀者同時重提
- **WHEN** transactions 競爭建立初次確認工作
- **THEN** 系統返回同一批次，每輪至多一項初次可執行工作

#### Scenario: Paused batch does not delay retention
- **GIVEN** 批次已暫停而其中申請到期
- **WHEN** retention 執行或管理員恢復
- **THEN** 個資與相依工作依原期限清理或略過，批次只保留不可識別 aggregate

#### Scenario: Cancellation preserves in-flight semantics
- **GIVEN** 一件工作已取得 SENDING 授權，其他工作仍未開始
- **WHEN** 管理員確認取消批次
- **THEN** 未開始工作停止，在途工作依原傳輸完成，Subscriber 狀態不被批次控制改寫

### Requirement: Aggregate-Only Administration And RBAC
系統 SHALL 以 `subscribers:view` 保護名單、預覽與批次 aggregate 讀取，並以 `subscribers:configure` 保護收集／寄信／保存／預算設定，以 `subscribers:send` 保護測試、開始、控制及安全重試。新增權限 SHALL 由 migration 冪等授予 ADMIN。API SHALL 使用同源 mutation、server session 操作者、安全稽核及 no-store 回應，不得洩漏 secret、任意收件人或 provider payload。

#### Scenario: View-only administrator cannot send
- **GIVEN** 管理員只有 `subscribers:view`
- **WHEN** 呼叫測試、開始、恢復、取消或重試 API
- **THEN** 系統拒絕操作且不建立工作、不呼叫 provider

#### Scenario: Batch progress distinguishes provider acceptance
- **WHEN** 管理員查看批次進度
- **THEN** UI 分列 queued、sending、accepted、retryable、unknown、failed、cancelled 與 expired，並明示 accepted 不代表送達或確認
