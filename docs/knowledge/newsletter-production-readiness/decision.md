# Newsletter 正式環境寄信決策與上線評估

- 查核日期：2026-09-05，10:25 起（Asia/Taipei）。
- 決策狀態：分析定稿；選用 Resend 免費方案作為第一階段建議，尚未申請服務、設定 DNS 或部署。
- 查核對象：SSH alias `linode`、`/var/www/products/lin_blog`、`blog_app`、`blog_db`、`https://nx.linstar.win`。
- 本機分析基準：`f539d1f49cd6c4c3d271f9714e04322d7c3ff67e`。
- 本文件記錄此時點的正式環境差異與決策；操作程序仍以 [Newsletter Runbook](../../runbooks/newsletter-consent-lifecycle.md) 為唯一來源。

> **歷史快照：** 本文件只描述 2026-09-05 當時正式環境與本機基準。#59–#65 已在後續分支實作未寄信收集、管理員手動分批補寄、持久化工作、失敗重試與獨立保存期限，但本文件沒有證據顯示它們已部署。下列「缺設定回 503」「30 天清理」「尚無 queue」只代表查核時的舊程式；目前契約與操作以 [Newsletter Runbook](../../runbooks/newsletter-consent-lifecycle.md) 為準。

## 決策

**沿用已實作的 Resend HTTPS API，以免費方案啟用訂閱服務信件，不自架 mail server，也不先新增 SES／SMTP adapter。正式環境目前尚未達到新版 Newsletter 的啟用條件。**

第一階段只寄送確認訂閱與管理訂閱所需的服務信件。文章通知指寄給可寄送名單的新文章彙整，現有程式尚未提供編輯、排程或群發能力；設定 Resend 不會自動補齊這些功能。領域名稱依 [GLOSSARY.md](../../../GLOSSARY.md)。

建議寄信子網域為 `news.linstar.win`，寄件者可用 `Lin Blog <newsletter@news.linstar.win>`。這是規劃值，尚未建立或驗證；須先確認 DNS 管理權限與子網域用途。Reply-To 與隱私聯絡地址先使用實際有人監看的既有信箱，避免額外購買信箱。兩者可以指向同一個既有收件匣，隱私聯絡地址須與 From 不同。

在已有 `linstar.win` 與可收信信箱、且未超過免費額度的前提下，**第一階段新增寄信服務費可為 US$0／月**。既有網域續費、Linode 費用與人工維運仍存在；這不表示保證免費送達或涵蓋未來群發成本。

## 正式環境實測證據

本次經 `ssh linode` 執行唯讀查核。SQL 使用 `PGOPTIONS=-c default_transaction_read_only=on` 與 `BEGIN READ ONLY`，只讀取 schema、migration 狀態及 aggregate counts，設定 5 秒 statement timeout。未讀取訂閱 Email、姓名或 token 內容。

容器環境變數與主機 `.env` 只在遠端轉成「缺少／空值／已設定／範例值特徵」後輸出；未輸出密鑰。網站只 GET 首頁；Resend 只做無認證 GET。未呼叫可能發布文章或清除資料的 maintenance endpoint，未提交訂閱或寄出測試信。

| 證據 | 正式環境查核結果 | 決策上的意義 |
|---|---|---|
| E1：應用容器 | `ghcr.io/hmj1026/lin_blog:v1.6.0`，running、healthy；2026-07-21 啟動 | 目前網站正常運作，但不能將本機新功能視為已部署 |
| E2：image 來源 | OCI revision `21c0d1d5cd590c29e379f20bb946e1f3bc4a6fff`；RepoDigest `sha256:719087c75a60175f7c30731ceaf383cf879e97178c1c9e3ec0b317bfdddd3426` | 應以 revision／digest 確認 artifact，不能只看 `package.json` 版本 |
| E3：主機 checkout | `5d0f486`，訊息為合併 `release/v1.4.7`；與執行 image 不一致 | 主機部署檔與容器程式存在版本落差 |
| E4：Compose 與部署腳本 | Compose 1.29.2；`/var/www/products/deploy.sh` 會 pull、`docker-compose down`、啟動容器及 migrate，未含 `APPROVED_REPO_DIGEST` preflight | 需要同步版本匹配的部署檔；既有部署方法會中斷服務，不能宣稱零停機 |
| E5：服務與網路 | app 綁 `127.0.0.1:3100`，PostgreSQL 綁 `127.0.0.1:5432`，兩容器 healthy；內部與公開首頁皆 HTTP 200 | 沿用既有反向代理與容器架構即可 |
| E6：寄信設定 | 主機 `.env` 與容器皆缺少五項 Resend／Newsletter 寄信設定；主機 Compose 也沒有對應傳入欄位 | **只加 `.env` 或只換 image 都不足以完成串接** |
| E7：reCAPTCHA | runtime site key、secret、hostname allowlist 皆存在；首頁含 reCAPTCHA 相關內容，未見既有 unavailable 文案 | 有既有設定可沿用；不代表 Google 驗證、前端 bundle 與真實訂閱流程已驗收 |
| E8：站台開關 | `SiteSetting` 一筆，`showNewsletter=true` | migration 不會替操作人員關閉此開關，上線前需要明確關閉舊入口 |
| E9：訂閱資料 | `Subscriber` 共 **3 筆**，3 筆皆有姓名；schema 只有舊版 id/name/email/createdAt/updatedAt | 這是舊訂閱紀錄，不能當成已有 Double opt-in 證據的可寄送名單 |
| E10：migration | 共 10 筆，無未完成且未回滾的 migration；最新為 `20260721000000_backfill_admin_access_permission`；無 lifecycle schema | `20260905010000_add_newsletter_consent_lifecycle` 尚未套用 |
| E11：maintenance | cron service active；新版腳本、cron 範例、`/etc/cron.d/lin-blog-maintenance` 與 `/etc/lin-blog/maintenance.env` 未見；使用者 crontab 無有效排程 | 尚無證據顯示新版每 5 分鐘 maintenance 已安裝 |
| E12：排程限制 | 可讀的 `/etc/crontab`、`/etc/cron.d` 及列出的 systemd timers 未見相關參照；`sudo -n crontab -l` 因需要密碼而無法讀取 | **root crontab 與外部排程服務未查明，不能斷言完全沒有排程** |
| E13：Cron secret | 主機與容器值仍符合 placeholder 特徵 | 應換成隨機正式密鑰，並同步所有排程呼叫端；本次未更換 |
| E14：Resend 連線 | 從 `blog_app` 對 `https://api.resend.com/emails` 無認證 GET 得 HTTP 401 | DNS／TLS／HTTPS 出站可達；401 為無認證結果，不是 API key 或寄信成功驗證 |
| E15：公開 DNS | `linstar.win` 的 NS 為 Cloudflare；根網域 MX、`_dmarc.linstar.win` TXT 及建議子網域 TXT／MX 的 `dig +short` 未回傳記錄 | DNS 設定可從 Cloudflare 著手；不能假定自訂網域已具收信或 DMARC 配置，也不能由此判斷 Resend 帳號狀態 |

五項缺少的設定為 `RESEND_API_KEY`、`NEWSLETTER_FROM_EMAIL`、`NEWSLETTER_REPLY_TO_EMAIL`、`NEWSLETTER_PRIVACY_EMAIL`、`NEWSLETTER_TOKEN_SECRET`。`NEXT_PUBLIC_SITE_URL` 已設定為正式網址。限流目前為 600 秒／5 次、`APP_REPLICA_COUNT=1`，符合新版現有單一實例限制。

## 上線對現有功能的影響

### 缺少寄信設定本身

依本機待上線的 [組合根](../../../web/src/modules/newsletter/index.ts)、[設定解析](../../../web/src/modules/newsletter/infrastructure/email/config.ts) 與 [申請 use cases](../../../web/src/modules/newsletter/application/use-cases.ts)：

| 情境 | 新版預期行為 |
|---|---|
| 保持 `showNewsletter=false`，未填寄信設定 | 隱藏招募入口；缺少 Resend 本身不會阻止一般文章、登入與內容管理 |
| 開關維持目前的 true，但設定缺漏 | 招募入口 unavailable；通過前置輸入／限流／CAPTCHA 檢查的申請回 503；更早失敗仍依各自錯誤契約回應 |
| 填了非空設定，但 key 無效、額度耗盡或 provider 故障 | runtime 檢查不會驗證 key 真偽；申請可能已回 202、紀錄已保存，實際寄送失敗只留下固定事件 |
| 已持有有效確認或管理憑證 | 確認、讀取管理資訊與取消不依賴寄出新信，也不受 acquisition 開關阻擋；仍需有效憑證及正常 DB |
| 重新申請管理信 | 屬於 acquisition，會受開關、CAPTCHA 與寄信設定限制；不能與「已有連結仍可取消」混為一談 |

目前使用 Next.js `after()` 回應後 best-effort 寄信，沒有持久化佇列、outbox 或自動重試。程序中止或 provider 失敗可能造成信未送達；讀者可於 10 分鐘冷卻期後重試。API 202 只表示請求受理，adapter 的 send success 也只表示 provider 接受，最終投遞仍須看 provider 狀態與實際收件。此取捨見 [ADR 0006](../../adr/0006-newsletter-post-response-email-delivery.md)。

Newsletter 模組載入時會建立限流器。非法限流參數或 `APP_REPLICA_COUNT>1` 可使相依路徑拋錯，因此「缺少寄信設定會降級」不等於所有錯誤設定都不影響主站。此次實測的單一實例與數值符合目前要求。

### 資料與部署影響

**現有 3 筆舊訂閱紀錄會被變更，即使 Newsletter 關閉或沒有 Resend。** [lifecycle migration](../../../web/prisma/migrations/20260905010000_add_newsletter_consent_lifecycle/migration.sql) 將舊資料改為 `PENDING`、清除姓名、保留 Email／原始建立時間、不填 confirmedAt，也不自動建立寄送工作。

舊資料的 `requestedAt` 固定為 **2026-09-05 00:00:00 UTC**，並非實際部署當下。maintenance 刪除 `requestedAt` 早於執行時點 30 天前的 PENDING。若部署晚於 2026-10-05 00:00:00 UTC，首輪 maintenance 就可能刪除尚未確認的這 3 筆。關閉 Newsletter 不會停掉此 retention 工作。

**2026-12-22 決策：保留這些紀錄。** 後續 migration `20261222000000_restart_legacy_newsletter_retention` 只對未曾重提的 legacy `PENDING`，把 `requestedAt` 改為套用當下，重新起算 30 天；不確認、不寄信、不給補寄資格。屆期仍未確認者照常清除，若要保存更久須另做決策。

**同日修訂：寄信就緒後才起算。** 寄信服務暫不接上，舊申請在此之前沒有確認的機會。`20261222010000_hold_legacy_newsletter_retention` 將其標記為 `retentionHeld`，maintenance 不清除；寄信開關開啟且設定齊備後，下一輪 maintenance 一次解除標記並起算 30 天，之後再關閉或重開都不重算。啟用寄信不會自動通知舊申請者，本人須重新填表才會收到確認信；重填視為新一輪，適用當時聲明的期限。寄信一直未啟用時沒有自動清除日，須定期檢視是否仍有保留必要。

決策是遵守既有 [ADR 0004](../../adr/0004-newsletter-double-opt-in.md)：舊紀錄不直接取得可寄送資格、不批次寄送確認信，也不在此次調查中更改保存政策。正式部署前必須確認備份與預期資料變更；若需要改變 migration timestamp 或保存策略，另做可審查的變更，不能在 prod 臨時改 SQL。

既有部署腳本會 `down` 後重啟 app 與 DB，且啟動 app 後才執行 migration，因此存在服務中斷與新程式／舊 schema 短暫不相容的窗口。應安排維護時段，於對外驗收前完成 migration。migration 後若出問題，採關閉入口並向前修正；單純換回舊 image 不等於可安全復原資料語意。

## 成本與替代方案

以下於 2026-09-05 重新讀取官方公開價格頁，美元計價；實際帳號適用條件、稅費、額度與未來價格以供應商當時規則為準。

| 方案 | 公開費率／限制 | 本專案額外工作 | 決策 |
|---|---|---|---|
| [Resend Free](https://resend.com/pricing) | US$0／月；3,000 封／月，最多 100 封／日 | 已有原生 fetch adapter；完成帳號、DNS、正式設定與驗收 | **第一階段採用** |
| [Resend Pro](https://resend.com/pricing) | US$20／月；50,000 封／月，無每日封數上限；仍受 API 速率等限制 | 可沿用 adapter；本方案價格為 transactional 欄位，不能視為已含所有 Broadcasts／Marketing 需求 | 需要較高每日量且優先降低工程成本時評估 |
| [Brevo Free](https://www.brevo.com/pricing/) | 帳號獲准寄送後，每日最多 300 封 | 新增 adapter、provider 設定與契約測試，更新隱私說明 | 額度較大，但目前只有 3 筆舊紀錄，改接收益不足 |
| [Amazon SES](https://aws.amazon.com/ses/pricing/) | 基本寄送 US$0.10／1,000 封，另有資料量及選用功能費用 | 新增 adapter／設定、AWS 權限、網域驗證、移出 sandbox 與額度申請 | 群發需求確立後優先比較的低單價方案 |
| 自架 mail server | 軟體可能免費；仍有主機、維護、IP 信譽與投遞成本 | 反向 DNS、SPF／DKIM／DMARC、退信、封鎖名單及寄送監控 | 不採用 |

SES 每月 10,000 封的基本寄送費約 US$1，不含其他費用；低單價不代表現階段總成本最低。沿用已存在的 Resend 可避免新增工程工作。

免費版的 100 封每日限制涵蓋確認、管理及重寄等實際寄送量，不能當成每天 100 個新訂閱名額。3 筆舊資料也不能用來預測未來流量。接近每日 80 封或每月 2,400 封時，建議提前人工檢查額度並重新評估方案；這是建議的營運門檻，程式目前沒有自動告警。

例如未來 500 人每週一封文章通知，約 2,000 封／四週，仍會超過免費版單日 100 封限制。群發屆時需另行設計可寄送名單檢查、退訂一致性、退信／complaint 抑制、排程、重試與重複寄送防護，不能只增加 API key 或在 request 中迴圈呼叫 send。

## 具體上線順序

以下為後續執行清單，**本次均未對 prod 執行**。完整指令與驗收契約沿用 Runbook，不另外建立第二份部署腳本。

### 1. 準備外部服務與信箱

- 在 Resend 建立並驗證 `news.linstar.win`（或確認後的同用途子網域），依 dashboard 的精確 hostname／value 設定 DKIM、SPF／寄送驗證記錄，安排適當 DMARC；不要盲目覆蓋根網域 DNS 或建立重複 SPF。
- 使用共享 IP 與既有網域，不加購專用 IP 或新網域。網站只需要向 Resend 發出 HTTPS，不必開放 25／465／587 inbound，也不需新增容器。
- 寄件地址不代表已有收件匣。根網域目前未查得 MX，不可直接假定 `reply@linstar.win` 能收信；先使用已確認可收信的既有地址。若日後要專屬網域收信，再另設信箱或轉寄。
- 建立寄信 API key、保管機密，關閉 open／click tracking。網站隱私說明應反映 Resend 與實際聯絡地址。
- 可用既有 [setup-newsletter.sh](../../../scripts/setup-newsletter.sh) 在具 Node.js 22 等前提的工作站引導設定，再經機密管理流程合併片段；目前 prod checkout 尚無此工具，不能直接假定已可執行。

### 2. 對齊發佈 artifact 與主機設定

- 選擇包含 Newsletter lifecycle 的新版本／commit image，記錄 immutable RepoDigest，對齊該版本的 Compose、部署腳本與 maintenance 檔。不要把目前既有 `v1.6.0` tag 當成新功能 image，也不要以覆蓋同名 tag 解決版本差異。
- 目前主機 checkout、容器 revision、本機 HEAD 三者不同；先檢查差異再同步必要部署檔，保留主機環境設定，不以整目錄覆蓋或未審查的 `git pull` 當作升級計畫。
- 新 [Compose](../../../docker-compose.yml) 已有五項寄信設定的 environment 映射；必須和 `.env` 一起上線。僅修改 host `.env` 或 `docker restart` 不會補齊容器環境，需要重建容器。
- 在 GitHub Actions 確認建置使用的 `NEXT_PUBLIC_SITE_URL` 與 `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`；它們需於 image build 時內嵌。沿用現有有效 site key，避免非必要換 key。Resend API key、CAPTCHA secret、token secret 只放 server runtime。
- 產生至少 32 字元的隨機 `NEWSLETTER_TOKEN_SECRET`。替換具有 placeholder 特徵的 `CRON_SECRET`，同步容器與已辨識的排程呼叫端。保持目前單一實例與有效限流設定。

### 3. 在維護時段完成資料與排程切換

- 上線前由管理操作明確設 `showNewsletter=false`，確認舊公開寫入入口停止；此次實測目前是 true。
- 執行 Runbook 的受限加密備份、restore 驗證及 aggregate checksum；重新查詢筆數，不假定部署日仍只有 3 筆。
- 套用目標 image 與 migration，確認舊資料預期轉為 PENDING、姓名清除、未自動寄信，並驗證首頁、文章、登入、後台與訂閱查詢。
- 先查明 root crontab／外部排程，避免重複呼叫或替換 secret 後破壞既有排程文章發布。再依 Runbook 安裝每 5 分鐘 maintenance、root-only 設定與日誌。
- maintenance 同時涉及排程文章、audit 與 Newsletter retention；正式呼叫會產生寫入，不可當成唯讀健康檢查。執行前確認固定 timestamp 對舊資料的清除結果。

### 4. 驗收後開啟 Newsletter

- 在 staging 驗證真實 CAPTCHA、確認信／管理信、HTML／plain-text 與實際收件；人工確認 Reply-To 能收到回覆、隱私信箱有人監看。
- 驗證申請 → PENDING → 明確確認 → CONFIRMED → 管理連結 → 明確取消 → UNSUBSCRIBED，以及重寄冷卻、有效舊連結與設定缺漏路徑。
- 模擬 provider 失敗，確認 202 不被誤當作送達成功；觀察 send failure、provider dashboard 與收件結果。既有 3 筆資料不作為批次測試收件名單。
- 依 Runbook 留下 `/privacy` 人工審閱、maintenance 最近成功、aggregate counts 與正式環境測試證據；全部完成後才開 `showNewsletter`。
- 故障時先關閉 acquisition，保留已有有效憑證的確認／取消能力，修正後再驗收，不逆轉姓名清除或恢復未確認即可寄送的舊語意。

## 日後更換寄信供應商

目前 [TransactionalEmailSender](../../../web/src/modules/newsletter/application/ports.ts) 已提供服務信件傳輸介面，但 [runtime config](../../../web/src/modules/newsletter/infrastructure/email/config.ts) 與 [組合根](../../../web/src/modules/newsletter/index.ts) 固定使用 Resend。不能把 SES／Brevo key 填入 `RESEND_API_KEY` 就完成切換。

真有需求時，新增對應 adapter、調整唯一 provider 設定解析與組合根，沿用既有 use cases／信件模板，補上失敗、逾時與成功契約測試；依專案規範先做 GitNexus impact analysis。更新實際 provider 的隱私說明與 DNS 後再切換。純傳輸服務切換應維持既有訂閱關係；若同時實質擴張用途、寄送範圍、接收者或保存政策，依 ADR／Runbook 處理同意版本與重新確認。

## 未確認事項與本次交付範圍

- 未登入 Cloudflare、Resend 或 Google 管理介面，無法確認帳號是否已建立、DNS 編輯權限、provider 額度、tracking 設定、reCAPTCHA allowlist 或信箱可用性。
- 未查詢 GitHub Actions secrets；runtime 有 site key 與首頁含 reCAPTCHA 不代表待上線 image 的 build 設定已正確。首頁 HTML 未直接包含 runtime site key；這不能單獨判定 bundle 缺 key。
- root crontab 因 sudo 密碼要求未讀取，外部 scheduler 亦未知。沒有嘗試繞過權限，也沒有要求密碼以擴大此次唯讀調查。
- 未驗證遠端備份可復原性、未執行登入或真實訂閱測試、未查看讀者個資、未寄信。SSH 帳號具有一般操作能力，唯讀由本次命令範圍限制；資料庫另以 read-only transaction 強制保護。
- 前一輪本機相關驗證：4 個測試檔、61 項測試通過，涵蓋 config、Resend adapter、use cases 與 lifecycle routes；這不是 prod 端到端驗收。
- 本次正式環境未更新檔案、未 pull／restart、未變更開關、未執行 migration 或 maintenance。只在本機新增本決策文件；一般 SSH／HTTP 存取可能留下系統既有存取紀錄。

## 參照

- [Newsletter 部署與維運 Runbook](../../runbooks/newsletter-consent-lifecycle.md)
- [部署總覽](../../deployment.md)、[Compose](../../../docker-compose.yml)、[部署腳本](../../../scripts/deploy.sh)
- [Double opt-in 決策](../../adr/0004-newsletter-double-opt-in.md)、[回應後寄信決策](../../adr/0006-newsletter-post-response-email-delivery.md)
- [過去 reCAPTCHA 設定供應鏈事故](../newsletter-recaptcha-unavailable/investigation.md)
- [Resend 價格](https://resend.com/pricing)、[網域設定](https://resend.com/docs/add-a-domain)
- [Brevo 價格](https://www.brevo.com/pricing/)、[SES 價格](https://aws.amazon.com/ses/pricing/)、[SES 正式寄送權限](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html)
