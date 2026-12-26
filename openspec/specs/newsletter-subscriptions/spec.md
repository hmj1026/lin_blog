# newsletter-subscriptions Specification

## Purpose
定義 Newsletter 從公開申請、Double Opt-in、保存期限、交易信投遞與重試，到受權限保護的後台管理及隱私安全邊界。

## Requirements

### Requirement: Persistent Newsletter Subscription
系統 SHALL 以正規化 Email 唯一的 `NewsletterSubscription` aggregate 保存 `PENDING → CONFIRMED → UNSUBSCRIBED` 目前狀態。公開申請只要求 Email；姓名 SHALL 只在持有效 confirmation token 的明確確認時選填。每輪申請 SHALL 保存 server 產生的識別、來源、聲明版本、當時保存政策與絕對期限；不得保存 CAPTCHA token、secret、原始 IP 或任意 client 名單。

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

### Requirement: Server-Verified reCAPTCHA v2
系統 SHALL 在訂閱表單使用 Google reCAPTCHA v2 checkbox，並由伺服器使用 server-only secret 驗證
token 與允許的 hostname。只有驗證成功的請求才可寫入訂閱資料；缺少設定、token 遺失、provider
逾時、hostname 不符或驗證失敗時 SHALL fail closed。public site key 可提供前端使用，secret 不得傳至
瀏覽器或出現在回應及日誌。

前端 widget 初始化 SHALL 具備韌性：系統 SHALL 於 `grecaptcha.render` 確實可呼叫後才執行渲染
（不得僅以 `window.grecaptcha` 物件存在為依據——loader stub 於 release script 載完前即存在）。
系統 SHALL 優先使用 `grecaptcha.ready()` 並以有界 polling/deadline 作為備援；ready callback
不存在、不回呼或 `render` 在 deadline 前仍不可用時 SHALL 進入失敗流程。widget 渲染呼叫失敗
（拋出例外）時 SHALL 呈現與 script 載入失敗相同的可恢復重新載入 UI，不得留下空白 widget
的靜默失敗狀態。retry、unmount 與多個表單 instance 共用 script 時 SHALL 清理 stale callback
與 timer,不得重複 render 或清除其他 instance 已成功的 widget。

#### Scenario: Successful checkbox verification permits subscription
- **GIVEN** 訪客完成 reCAPTCHA v2 checkbox 且 Google 回傳成功及允許的 hostname
- **WHEN** 其他輸入與限流檢查也通過
- **THEN** 系統繼續執行訂閱建立或冪等成功流程

#### Scenario: Missing or invalid CAPTCHA prevents persistence
- **GIVEN** CAPTCHA token 缺少、無效、過期或 hostname 不符
- **WHEN** 訪客送出訂閱
- **THEN** 系統回傳可恢復的泛化驗證錯誤且不寫入資料庫

#### Scenario: CAPTCHA configuration or provider failure fails closed
- **GIVEN** site key/secret 未設定，或 Google 驗證服務逾時或失敗
- **WHEN** 訪客嘗試訂閱
- **THEN** 系統不建立訂閱資料，並顯示可稍後重試但不洩漏內部設定的訊息

#### Scenario: Widget renders only after grecaptcha.render is available
- **GIVEN** Google api.js loader stub 已載入（`window.grecaptcha` 存在）但 release script 尚未載完（`grecaptcha.render` 尚未定義）
- **WHEN** 表單初始化 CAPTCHA widget
- **THEN** 系統等待 `grecaptcha.render` 可呼叫後才渲染 widget，訪客最終可見並可完成 checkbox

#### Scenario: Widget render failure surfaces recoverable UI
- **GIVEN** `grecaptcha.render` 呼叫拋出例外（例如 provider 錯誤）
- **WHEN** 表單初始化 CAPTCHA widget
- **THEN** 系統呈現可恢復的「重新載入驗證」UI 與說明文字，不留下空白 widget，且重新載入入口可重試整個初始化流程

#### Scenario: Widget readiness has a bounded fallback
- **GIVEN** `window.grecaptcha` 已存在但 `ready` 不存在、ready callback 不回呼或 `render` 持續不是 function
- **WHEN** 表單初始化 CAPTCHA widget 且等待超過 readiness deadline
- **THEN** 系統呈現可恢復的「重新載入驗證」UI，不無限輪詢、不留下空白 widget，且不拋出未處理例外

#### Scenario: Retry and unmount invalidate stale initialization
- **GIVEN** 表單在 CAPTCHA readiness 等待期間被 unmount 或使用者觸發重新載入驗證
- **WHEN** 舊的 ready/polling callback 之後執行
- **THEN** 舊 callback 不得 render widget、改寫新的狀態或清除其他 instance 的 widget

### Requirement: Newsletter-Specific Rate Limiting
系統 SHALL 在廉價輸入格式驗證後、呼叫 CAPTCHA provider 與資料庫前，對公開訂閱 API 套用獨立且可設定的限流政策。
預設門檻 SHALL 為同一來源雜湊每 10 分鐘最多 5 次；有效設定可覆寫此值，無效或非正整數設定 SHALL fail fast。超過
門檻時 SHALL 回傳 `429` 與 `Retry-After`，不得繼續外部驗證或資料寫入。限流與日誌使用的請求來源
識別不得保存原始 IP 或完整 Email。

#### Scenario: Requests within the limit proceed
- **GIVEN** 請求來源尚未超過訂閱端點的設定門檻
- **WHEN** 訪客送出訂閱
- **THEN** 系統允許已通過格式驗證的請求繼續進行 CAPTCHA 驗證

#### Scenario: Default policy is measurable
- **GIVEN** 未覆寫訂閱限流設定
- **WHEN** 同一來源雜湊在 10 分鐘視窗內送出請求
- **THEN** 前 5 次可依序進入後續驗證，第 6 次 SHALL 回傳 `429` 與正確 `Retry-After`

#### Scenario: Excessive requests are stopped before external work
- **GIVEN** 請求來源已超過訂閱端點的設定門檻
- **WHEN** 再次送出訂閱
- **THEN** 系統回傳 `429` 與 `Retry-After`，且不呼叫 Google、不查詢或寫入訂閱資料

### Requirement: Authorized Subscriber Administration
The system SHALL provide authorized, bounded subscriber administration with searchable URL state, pagination, retryable failures, copyable contact data, and aggregate growth summaries without adding bulk messaging capability.

#### Scenario: Authorized admin views subscribers
- **WHEN** an authenticated user with `subscribers:view` requests the subscriber admin page
- **THEN** the system SHALL display a bounded page containing only the safe subscriber DTO
- **AND** SHALL display total count and recent aggregate growth counts

#### Scenario: Admin searches by name or email
- **WHEN** an authorized admin submits a bounded name or email query
- **THEN** the system SHALL return matching subscribers with page metadata
- **AND** SHALL preserve the query and page in the URL

#### Scenario: Subscriber request fails
- **WHEN** a recoverable subscriber list request fails
- **THEN** the page SHALL show a generic privacy-safe error and a retry action

#### Scenario: Unauthorized access reveals no subscriber data
- **WHEN** an unauthenticated user or a user without `subscribers:view` requests the page or endpoint
- **THEN** the system SHALL reveal no subscriber records, counts, query matches, or email existence information

#### Scenario: Upgrade provisions the subscriber permission without manual bootstrap
- **WHEN** the application upgrade is deployed to an existing database
- **THEN** the `subscribers:view` permission SHALL exist and SHALL be assigned to the intended administrator role without requiring a seed reset

#### Scenario: Permission provisioning migration is idempotent
- **WHEN** the permission provisioning migration runs more than once
- **THEN** it SHALL NOT create duplicate permissions or role assignments

### Requirement: Subscriber Privacy And Safe Logging
系統 SHALL 僅收集本期功能必要的訂閱資料，且應用日誌不得記錄 CAPTCHA token、secret、完整姓名、
完整 Email、原始 IP 或完整 request body。可觀測性資料僅得包含 request id、結果類型、泛化錯誤碼及
不可逆或遮罩後的識別；後台名單可顯示同意版本與訂閱表單位置，不得顯示 CAPTCHA、限流、來路網址或 IP。

#### Scenario: Sensitive subscription fields are absent from logs
- **WHEN** 訂閱成功、重複、驗證失敗或 provider 發生錯誤
- **THEN** 日誌不包含 CAPTCHA token/secret、完整姓名、完整 Email、原始 IP 或完整請求內容

#### Scenario: Admin DTO contains only required subscriber fields
- **WHEN** 已授權管理者讀取訂閱者名單
- **THEN** 回應只包含名單所需的識別碼、姓名、Email、狀態、同意版本、訂閱表單位置與時間欄位，不包含 CAPTCHA、來路網址或 IP

### Requirement: Configurable Homepage Newsletter Section
系統 SHALL 以站台設定的 `showNewsletter` 開關控制所有訂閱區塊的顯示與申請，預設為關閉。後台電子報頁
SHALL 是此開關與訂閱文案的唯一編輯位置，儲存後前台 SHALL 依最新設定值渲染或隱藏訂閱區塊，
不需重新部署。

#### Scenario: Admin enables the homepage newsletter section
- **GIVEN** 具有訂閱服務設定權限的管理者於後台電子報頁看到訂閱開關且目前為關閉
- **WHEN** 管理者開啟該開關並儲存
- **THEN** 前台 SHALL 在版型指定的位置顯示訂閱區塊，且設定值持久化於站台設定資料

#### Scenario: Toggle off hides the homepage section
- **GIVEN** `showNewsletter` 目前為開啟
- **WHEN** 管理者關閉該開關並儲存
- **THEN** 首頁與頁尾 SHALL 不渲染訂閱區塊

#### Scenario: Default keeps the section hidden
- **GIVEN** 全新環境未曾調整站台設定
- **WHEN** 訪客開啟首頁
- **THEN** 首頁與頁尾不顯示訂閱區塊（預設 `false`），且後台開關可將其開啟

#### Scenario: 自訂訂閱文案
- **GIVEN** 管理者填寫了訂閱區塊的標題、說明或確認信提示
- **WHEN** 訪客瀏覽訂閱區塊或送出申請
- **THEN** 系統顯示自訂文字，且固定的寄送頻率、內容與保存期限說明仍完整顯示
- **AND** 留空時使用預設標題，不顯示說明與提示

### Requirement: Independent Collection And Email Controls
系統 SHALL 以 `showNewsletter` 控制公開收集，以預設關閉的 `newsletterEmailEnabled` 控制所有後續 Newsletter provider 呼叫。寄信關閉或設定缺漏時，合法訂閱仍 SHALL 保存為具新版延後聲明的 PENDING，不簽 token、不建立寄送工作、不呼叫 provider。有效既有 confirmation／management token SHALL 仍可使用。

#### Scenario: Collection works without transport configuration
- **GIVEN** 收集開啟，寄信關閉且寄信服務、mailbox 與 token secret 未設定
- **WHEN** 訪客通過輸入、限流與 CAPTCHA
- **THEN** 系統保存 PENDING 延後申請，沒有 token、工作、配額或 provider 呼叫

#### Scenario: Email shutdown stops subsequent calls
- **GIVEN** 尚有待辦工作或授權批次
- **WHEN** 管理員關閉寄信
- **THEN** 系統不開始新的 provider 呼叫；已取得傳輸授權的在途信件依協調規則完成

### Requirement: Request Retention Snapshot
延後確認政策 SHALL 為 30–365 天整數，預設 180 天，且只適用新輪次。client 顯示值只能縮短 server 政策。首次 confirmation 工作可能被 provider 接受後，當輪截止 SHALL 取原期限與首次可能接受後 30 天的較早者；重提、重試、暫停及配置改變不得延長。到期 PENDING 與其相依工作 SHALL 由有界 maintenance 清理。改版前的 PENDING SHALL 在寄信開關開啟且設定齊備前不清除，就緒後一次起算 30 天，其後開關變更不得重算；本人於起算前重提 SHALL 視為新一輪。

#### Scenario: Legacy retention starts once when delivery becomes ready
- **GIVEN** 改版前的 PENDING 尚未起算保存期
- **WHEN** 寄信首次就緒後 maintenance 執行，之後寄信又被關閉並重新開啟
- **THEN** 保存期只由首次就緒起算 30 天，屆期未確認即清除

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
暫時失敗 SHALL 以 5 分鐘、30 分鐘、2 小時退避，最多四次 attempt，429 同時遵守 Retry-After，401／403 暫停目前配置，期間 SHALL 只放行管理者測試，且僅在測試被 provider 接受後恢復。UNKNOWN SHALL 保守保留配額，且只在原 key、完全相同 payload、token、輪次與配置於首次 attempt 後 23 小時內重試；寄信服務無法以識別碼排除重複寄送時，SHALL NOT 重試 UNKNOWN。超窗或不安全時 SHALL 停止並要求逐筆核對；人工結案不得宣稱 provider 接受、送達或 CONFIRMED。

#### Scenario: Unknown result retries with the original message
- **GIVEN** provider 結果不明且所有安全條件仍有效
- **WHEN** 退避後 dispatcher 重試
- **THEN** 系統使用原 idempotency key 與相同 payload，不重複消耗邏輯寄件配額

#### Scenario: Administrator test resumes an authentication pause
- **GIVEN** 401／403 已暫停目前配置，且有讀者工作待寄
- **WHEN** 管理者測試被 provider 接受
- **THEN** 系統解除暫停並繼續寄送；測試失敗時維持暫停，讀者工作不消耗 attempt

#### Scenario: Unsafe retry remains for review
- **GIVEN** 結果不明已超過安全視窗或配置／token／輪次改變
- **WHEN** background 或管理員嘗試重試
- **THEN** 系統不建立新 key，停止自動重試並顯示需人工核對

#### Scenario: Provider without idempotency never retries an unknown result
- **GIVEN** 使用 Cloudflare 寄信，且一次呼叫逾時
- **WHEN** 退避時間到期或管理員嘗試重試
- **THEN** 系統不再呼叫寄信服務，工作維持 UNKNOWN 並要求人工核對

### Requirement: Selectable Email Provider
系統 SHALL 以 `EMAIL_PROVIDER` 選擇 Resend（預設）或 Cloudflare Email Sending，並由 Newsletter 與合作聯絡通知共用。所選服務設定不齊或值無效時，寄信 SHALL 視為未設定，並只回報缺少的變數名稱。更換服務 SHALL 使既有測試證據失效。隱私說明 SHALL 顯示實際選用的服務。日誌 SHALL NOT 包含收件人、信件內容、金鑰或服務商的錯誤原文。

#### Scenario: Incomplete provider settings disable sending
- **GIVEN** `EMAIL_PROVIDER` 為 cloudflare，但未設定 API token
- **WHEN** 管理員查看寄信準備狀態
- **THEN** 系統列出 `CLOUDFLARE_EMAIL_API_TOKEN`，且不改用其他服務寄送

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
具 `subscribers:send` 的管理員 SHALL 只能由有效 server preview 冪等建立持久化批次，保存操作者、規則與 aggregate；開始交易重新核對當輪，回傳實際納入與略過。批次工作 SHALL 沿用原 dispatcher，補寄每日預設最多 60 並受全站每日 80、每月 2,400 限制；即時 confirmation、management 與 test 優先。暫停／取消只阻止未開始工作，不修改訂閱關係；恢復重查 readiness、輪次與期限。在途信不可撤回，安全重試沿用原工作。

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
- **THEN** 未開始工作停止，在途工作依原傳輸完成，訂閱關係狀態不被批次控制改寫

### Requirement: Aggregate-Only Administration And RBAC
系統 SHALL 以 `subscribers:view` 保護名單、預覽與批次 aggregate 讀取，並以 `subscribers:configure` 保護收集／寄信／保存／預算設定，以 `subscribers:send` 保護測試、開始、控制及安全重試。新增權限 SHALL 由 migration 冪等授予 ADMIN。API SHALL 使用同源 mutation、server session 操作者、安全稽核及 no-store 回應，不得洩漏 secret、任意收件人或 provider payload。

#### Scenario: View-only administrator cannot send
- **GIVEN** 管理員只有 `subscribers:view`
- **WHEN** 呼叫測試、開始、恢復、取消或重試 API
- **THEN** 系統拒絕操作且不建立工作、不呼叫 provider

#### Scenario: Batch progress distinguishes provider acceptance
- **WHEN** 管理員查看批次進度
- **THEN** UI 分列 queued、sending、accepted、retryable、unknown、failed、cancelled 與 expired，並明示 accepted 不代表送達或確認

### Requirement: Subscriber Export
同時具有 `subscribers:view` 與 `exports:download` 權限的管理者 SHALL 能依目前篩選條件匯出訂閱者 CSV，並留下稽核紀錄。

#### Scenario: 匯出篩選結果
- **GIVEN** 名單目前只顯示已訂閱者
- **WHEN** 管理者確認匯出
- **THEN** 檔案只含符合條件的訂閱者與名單欄位
- **AND** 稽核紀錄記載操作者、時間、狀態條件與筆數，不含 Email 或搜尋文字

#### Scenario: 匯出前提醒
- **WHEN** 管理者準備匯出
- **THEN** 畫面說明檔案下載後無法收回，且不受網站保存期限控制

#### Scenario: 缺少匯出權限
- **WHEN** 只有名單檢視權限的人嘗試匯出
- **THEN** 系統拒絕，且不建立檔案

### Requirement: Permanent Subscriber Erasure
系統 SHALL 允許具有 `subscribers:configure` 權限的管理者依當事人要求永久刪除訂閱者個資。確認時 SHALL 要求輸入該筆 Email，並說明無法還原。

#### Scenario: 永久刪除
- **WHEN** 管理者輸入正確的 Email 並確認
- **THEN** 訂閱資料與相關寄送工作被永久刪除，既有的確認與管理連結失效
- **AND** 稽核紀錄只記載操作者、時間與結果，不含 Email

#### Scenario: 已取消的訂閱者
- **WHEN** 管理者處理已取消的訂閱者
- **THEN** 系統另外要求確認當事人已提出刪除要求
- **AND** 後台不提供將其改回已訂閱的功能

#### Scenario: 信件正在寄送
- **WHEN** 該訂閱者有正在寄送的信件
- **THEN** 系統拒絕刪除，並提示稍後再試

#### Scenario: 無法留下刪除紀錄
- **WHEN** 稽核紀錄寫入失敗
- **THEN** 系統不刪除該筆資料，並提示管理者稍後再試

#### Scenario: 刪除後重新訂閱
- **GIVEN** 某個 Email 的個資已刪除
- **WHEN** 當事人重新申請訂閱
- **THEN** 系統視為新的申請，並要求重新確認
