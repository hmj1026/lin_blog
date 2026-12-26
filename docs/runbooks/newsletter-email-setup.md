# 從零建立 Newsletter 寄信服務

本教學適用於 `https://nx.linstar.win`，使用既有 Linode／Docker 主機及 Resend。
你不需要另外架 mail server。網站透過 HTTPS 請 Resend 寄信，收件匣仍由原本的信箱服務提供。
本文負責帳號、DNS、金鑰與設定準備；資料遷移、maintenance 及啟用驗收以
[Newsletter lifecycle Runbook](newsletter-consent-lifecycle.md) 為準。

未寄信先收集、持久化寄送與管理員啟動補寄已在目前分支實作；是否已部署到特定環境仍須依部署紀錄確認。
設計背景保留在 [補充規劃](../knowledge/newsletter-production-readiness/deferred-delivery-plan.md)，實際操作契約以 lifecycle Runbook 為準。

## 1. 準備需要的帳號與資料

- 可登入 [Resend](https://resend.com/signup) 的帳號。
- `linstar.win` 的 [Cloudflare 管理權限](https://dash.cloudflare.com/)。若網域已搬家，使用當前 DNS 供應商。
- 至少一個有人監看的既有信箱，例如自己的 Gmail；不用先買新的付費信箱。
- 正式網站網址 `https://nx.linstar.win`。
- 可在本機登入 GitHub、在終端機使用 `ssh linode` 的環境。

建議使用 `news.linstar.win` 作為寄信子網域，From 為
`Lin Blog <newsletter@news.linstar.win>`。同一網域底下建立子網域通常不需要再付網域註冊費。
開始前先確認此子網域沒有其他用途。

Resend 免費 transactional 方案於 2026-09-05 列出每月 3,000 封、每日最多 100 封。
確認信、管理信與重寄都計入額度；不是每天 100 位新訂閱者。以
[官方價格頁](https://resend.com/pricing) 與實際帳號額度為準，初期不用加購專用 IP。

## 2. 在 Resend 加入寄信網域

1. 登入 Resend，開啟 [Domains](https://resend.com/domains)。
2. 選擇新增網域，輸入 `news.linstar.win`，依帳號畫面選擇適合的區域。
3. 保留網域設定頁；接下來需要它提供的 DNS 記錄。
4. 不要拿測試用寄件網域當成正式寄件地址。正式對任意讀者寄信前，須完成自己的網域驗證。

Resend 畫面會列出記錄類型、名稱及值。**實際值必須從你的帳號複製**，不能照抄網路教學中的 DKIM 公鑰。
官方參考：[Add a domain](https://resend.com/docs/add-a-domain)。

## 3. 在 Cloudflare 新增 DNS 記錄

1. Cloudflare → 選擇 `linstar.win` → DNS → Records。
2. 按 Resend 列出的每一筆記錄選 Add record，填入對應 Type、Name、Content；MX 另填 Priority。
3. DKIM 通常是 TXT；寄送驗證可能另有 SPF TXT 與供退信使用的 MX。以 Resend 此網域畫面為準。
4. Cloudflare 若會補上 `linstar.win`，先檢查儲存後的完整名稱，避免變成 `...linstar.win.linstar.win`。
5. 若供應商要求 CNAME，郵件驗證用途使用 DNS only；TXT／MX 本身沒有橘雲代理選項。
6. 保留現有網站 A／AAAA／CNAME 與收信 MX。不要把寄送子網域的記錄錯加到根網域。
7. 同一 hostname 只能有一筆 SPF policy；已有 SPF 時先整合，不能新增第二筆互相衝突的 `v=spf1`。
8. 返回 Resend，按驗證並等待狀態成為 Verified。傳播需要時間；Pending 時先核對名稱和值，不要反覆新增相同記錄。

如供應商尚未引導 DMARC，可在檢查既有政策後，為寄信子網域規劃 `_dmarc.news.linstar.win`
TXT，例如從 `v=DMARC1; p=none` 開始觀察。這不是強制阻擋冒用的政策；確認合法郵件均對齊後再評估
`quarantine`／`reject`。若需 DMARC 報告，使用實際可收件、有人處理的報告地址，勿填不存在的信箱。

可在終端機用 `dig +short` 查詢自己剛建立的完整記錄名稱。DKIM selector 與退信 hostname
須用 Resend 畫面的值；查詢沒有結果時先處理 DNS，再往下做寄信測試。

## 4. 決定 From、Reply-To 與隱私聯絡地址

| 設定 | 用途 | 範例／選擇方式 |
|---|---|---|
| `NEWSLETTER_FROM_EMAIL` | 讀者看到的寄件者；名稱只由這裡決定，不會跟著後台站點名稱改變 | `Lin Blog <newsletter@news.linstar.win>`；網域必須已驗證 |
| `NEWSLETTER_REPLY_TO_EMAIL` | 讀者按回覆時的目的地 | 既有且有人監看的信箱 |
| `NEWSLETTER_PRIVACY_EMAIL` | 隱私說明與信件中的聯絡地址 | 既有且有人監看的信箱，須與 From 不同 |
| `NEWSLETTER_TEST_EMAIL` | 管理者測試信的固定收件人 | 預先核准、可實際收信且有人監看的信箱 |

Reply-To 與隱私聯絡地址可以使用同一個既有信箱。
**驗證寄信網域不會自動建立收件匣**；除非另有收信或轉寄設定，不能假定 `reply@linstar.win` 能收信。
使用既有 Gmail 等收件地址作為 Reply-To，不表示可以用未驗證的 Gmail 網域當 Resend From。

## 5. 建立金鑰並關閉追蹤

1. Resend → [API Keys](https://resend.com/api-keys) → Create API key。
2. 取容易辨識的名稱，例如 `lin-blog-production`；依介面選擇僅寄送所需的權限與指定網域。
3. 將 key 存入密碼管理器，稍後用於 `RESEND_API_KEY`。不要放在聊天、Git、截圖或 `NEXT_PUBLIC_*`。
4. 到寄信網域設定，關閉 open tracking 與 click tracking，避免確認連結被改寫或加入追蹤像素。
5. 建立至少 32 字元的隨機 `NEWSLETTER_TOKEN_SECRET`；它用於確認／管理憑證，與 Resend key 不同。

若不想手動準備變數，可在本機專案根目錄執行既有精靈：

```bash
bash scripts/setup-newsletter.sh
```

需要 Node.js 22 以上、Git 與互動終端機。精靈會開啟相關網頁、引導輸入並產生
被 Git 忽略的 `.env.newsletter-setup` 設定片段，也可在詢問後更新兩項 GitHub 建置 secrets。
它不會部署、執行 migration、寄出 Newsletter 或自動開啟功能。此片段不是完整 prod `.env`。

官方參考：[建立 API key](https://resend.com/docs/create-an-api-key)、
[tracking 設定](https://resend.com/docs/dashboard/domains/tracking)。

## 6. 確認 reCAPTCHA 與 GitHub 建置設定

1. 開啟 [Google reCAPTCHA 管理台](https://www.google.com/recaptcha/admin)。
2. 使用 reCAPTCHA v2 的「我不是機器人」checkbox，確認允許 `nx.linstar.win`；hostname 不包含 `https://` 或路徑。
3. 若正式環境已使用有效 key，沿用即可，不必為了 Resend 重新建立。
4. GitHub 專案 → Settings → Secrets and variables → Actions → Repository secrets。
5. 確認 `NEXT_PUBLIC_SITE_URL=https://nx.linstar.win` 及 `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`。
6. host runtime 另設 `RECAPTCHA_SECRET_KEY`、`RECAPTCHA_ALLOWED_HOSTNAMES=nx.linstar.win`，site key 與 build 的值保持一致。

`NEXT_PUBLIC_*` 在 image 建置時內嵌。只修改主機 `.env` 再 restart，無法修復缺 key 的前端 bundle。
Resend key、reCAPTCHA secret 與 token secret 不應傳入 image build。

## 7. 將設定合併到正式主機

先依 lifecycle Runbook 完成版本選擇與部署前準備。2026-09-05 查核發現，prod 的 Compose
尚無寄信變數映射，不能只加 `.env`；需同步目標版本的 Compose。可參考
[當次正式環境決策](../knowledge/newsletter-production-readiness/decision.md)，部署時重新核對現況。

```bash
ssh linode
cd /var/www/products/lin_blog
```

使用終端編輯器編輯既有 `.env`，只合併需要的 KEY；保留 DATABASE_URL、登入、儲存等設定。
以下為需填入的內容，佔位文字不能直接拿去寄信：

```dotenv
RESEND_API_KEY="填入自己的Resend金鑰"
NEWSLETTER_FROM_EMAIL="Lin Blog <newsletter@news.linstar.win>"
NEWSLETTER_REPLY_TO_EMAIL="填入實際有人監看的信箱"
NEWSLETTER_PRIVACY_EMAIL="填入實際有人監看的隱私聯絡信箱"
NEWSLETTER_TEST_EMAIL="填入預先核准的管理者測試信箱"
NEWSLETTER_TOKEN_SECRET="填入至少32字元的隨機密鑰"
CRON_SECRET="填入maintenance使用的獨立隨機密鑰"
NEXT_PUBLIC_SITE_URL="https://nx.linstar.win"
```

加上前節 reCAPTCHA 設定，並依 lifecycle Runbook 設定當前版本的啟用條件。
設定檔應限制為部署帳號可讀，不納入版控；不要把精靈片段直接覆蓋整份 `.env`。

從 CI 取得包含新功能與正確 build 設定的 immutable image，依專案部署流程與維護時段上線。
若只是更新已部署版本的 server runtime 值，仍需要重建 app 容器才能載入新環境；
`docker restart` 不會重新解析 Compose 的 `.env`。版本升級還包含 migration 等工作，不能用單純 restart 代替。

## 8. 驗證後再正式使用

1. 依 lifecycle Runbook 完成 migration、每 5 分鐘 maintenance 與 `/privacy` 審閱。
2. 在 staging 使用自己的測試信箱走完整申請流程，完成真實 reCAPTCHA。
3. Resend dashboard 應能看到寄送事件；實際檢查收件匣與垃圾郵件夾。
4. 開啟確認連結後再明確確認，後台狀態才應成為 `CONFIRMED`。
5. 申請管理信並完成取消，確認後台狀態改為 `UNSUBSCRIBED`。
6. 回覆測試信，確認 Reply-To 信箱真的收得到；檢查 HTML／純文字都有正確聯絡資訊且未開追蹤。
7. 依 Runbook 完成正式環境驗收並啟用，監看失敗事件與剩餘額度。

只看到 HTTP 202 不代表信已寄達；provider 接受寄件也不保證進收件匣。公開請求會把服務信工作與訂閱資料
原子保存，再由 maintenance 的共用 dispatcher 依額度處理。暫時性錯誤採有限退避；結果不明或超出安全
視窗的工作會停下等待管理員核對，不會以新 key 無差別重寄。讀者重新申請仍受 10 分鐘冷卻期限制。
不要用正式舊訂閱名單群發測試或批次補確認信。

## 9. 常見問題

| 現象 | 依序檢查 |
|---|---|
| Resend 網域一直 Pending | DNS hostname 是否重複補根網域、記錄值／MX priority 是否正確、DNS 是否已傳播 |
| provider 回 401／403 | runtime key 是否正確、權限及網域限制、From 是否屬於 Verified 網域；不要把 key 印到 log |
| provider 回 429 或顯示 quota | dashboard 的每日／每月額度與 API 速率；不要以密集重試處理額度不足 |
| 已受理但沒收到信 | 先看 Resend 事件，再看垃圾郵件、bounce 原因與應用 send failure；202 不等於送達 |
| 修改 `.env` 無效 | Compose 是否映射 KEY、app 是否已重建、前端 key 是否需重建 image |
| CAPTCHA 無法使用 | v2 checkbox 類型、site／secret 是否配對、正式 hostname allowlist、bundle build key |
| 管理或確認連結失效 | 有效期限、是否已被新狀態取代；依畫面重新申請，不在資料庫手動改 token |
| 根網域信箱收不到回覆 | 是否真正有 MX／收件或轉寄服務；From 網域驗證不等於建立信箱 |

## 10. 改用 Cloudflare 寄信

寄信服務由 `EMAIL_PROVIDER` 決定，預設 `resend`；電子報與合作聯絡通知共用。設定精靈只支援 Resend，改用 Cloudflare 時須手動設定。

**免費方案不適用：** Cloudflare 的 Workers Free 只能寄給帳號內已驗證的地址。要寄給一般讀者須使用 Workers Paid，每月含 3,000 封，超過另計。
以[官方價格頁](https://developers.cloudflare.com/email-service/platform/pricing/)為準（2026-12-26 查閱）。

1. 在 Cloudflare 的 Email Service 加入寄信網域，等待驗證完成。
2. 建立只有 Email Sending: Edit 權限的 API token，存入密碼管理器。
3. 在主機的 `.env` 設定 `EMAIL_PROVIDER="cloudflare"`、`CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_EMAIL_API_TOKEN`；`NEWSLETTER_FROM_EMAIL` 須屬於已驗證的網域。
4. 重建容器後寄出管理者測試信。更換服務後，先前的測試結果不再有效，進行中的補寄批次會暫停。

與 Resend 的差異：

- **結果不明的信不會自動重試。** Cloudflare 沒有防止重複寄送的識別碼，逾時的信須人工核對後結案。
- 日誌的 `providerCode` 為 `10208` 時，代表方案只允許寄給已驗證的地址。
- 額度用完與速率限制都回 429，無法區分。

隱私權頁會依設定顯示實際使用的服務。

## 11. 未來額度與功能擴充

小量服務信件先使用免費版。接近每日 80 封或每月 2,400 封時，可提前檢查額度並規劃升級；
這是建議營運門檻，程式沒有自動額度告警。
若未來要寄文章通知，還需要群發／排程與退訂、退信、重試管理；本教學不會自動加入該功能。
數百人的單次寄送即使月總量低，也可能超過 Resend 免費版每日 100 封限制。
屆時依總成本比較 Resend 付費版與 Amazon SES，無須先架自己的 mail server。

## 12. 啟用後如何補寄先前的確認信

此流程須先把目前分支部署到目標環境，完成 migration、maintenance、readiness 與真實測試信驗收後才能操作。
只填入 Resend key、開啟 `showNewsletter` 或開啟寄信不會自動補寄。

1. 在未建寄信服務時，開啟收集入口、保持寄信關閉；表單告知讀者日後會寄確認信及保存期限。
2. 依本教學第 1–7 節建立服務並部署設定，確認 maintenance 每 5 分鐘執行。
3. 後台開啟寄信，寄一封到預先設定的管理者測試信箱，檢查實際收件、Reply-To 與 Resend 記錄。
4. 開啟「確認信補寄」預覽，核對合格筆數、過期／舊來源排除數與每日剩餘預算。
5. 按「開始補寄」建立本次批次。單純啟用寄信不會寄出先前累積的申請；之後新申請會走一般寄送流程。
6. 查看待寄、provider 已接受、失敗與需核對筆數；背景工作會依配額分日處理，不會一次塞滿免費額度。
7. 需要停止時暫停該批次；要停止所有寄信則關寄信開關，收集入口可保持開啟。修正後重新測試再恢復，先前已寄出的信無法撤回。
8. 對可重試工作使用安全重試；結果不明者先核對，不使用無差別全部重寄。讀者確認後才成為已確認訂閱者。

具體資格、180 天等待上限、首次寄出後的確認保存期、每日補寄配額、結果不明處理與驗收，以
[Newsletter lifecycle Runbook](newsletter-consent-lifecycle.md) 為操作 SSOT。補充規劃保留需求與設計脈絡。
prod 原有 3 筆舊紀錄不直接納入此補寄；本文不授權對舊名單群發。
