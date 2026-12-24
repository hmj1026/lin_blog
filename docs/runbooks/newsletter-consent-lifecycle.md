# Newsletter Double Opt-in 部署與維運 Runbook

本文件是 Newsletter lifecycle 與 #59–#65 無寄信收集、保存政策、持久化傳輸、測試、安全重試及延後確認補寄的部署 SSOT。適用於 Email-first 的
`PENDING → CONFIRMED → UNSUBSCRIBED` 流程；本期不含文章 campaign、
bounce／complaint webhook。當事人要求刪除個資時，由具 `subscribers:configure` 的管理者在電子報頁永久刪除，
步驟與限制見[後台指南](../admin-guide.md#電子報)。本變更取代 `add-newsletter-integration` 的立即訂閱、
可識別重複 Email、GET mutation 與 CSV 匯出衝突契約。所有範例只使用 placeholder，正式值不得
寫入版控或日誌。

首次建立寄信服務請先閱讀 [從零建立 Newsletter 寄信服務](newsletter-email-setup.md)：
包含 Resend 帳號、Cloudflare DNS、寄件與收件信箱、API key、reCAPTCHA、GitHub 建置設定、
正式主機環境變數及真實收信驗證。完成設定準備後，再依本文件處理 migration 與啟用。

> #59–#65 已提供獨立開關、無寄信收集、保存政策、持久化傳輸、管理者測試、安全重試、補寄預覽與手動批次。新增 key、開啟寄信或重啟不會自動處理累積名單。DNS、真實收信、staging restore 與正式切換仍須在目標環境依第 8 節取得證據。

### 先收集、不寄信

在 `/admin/subscribers` 以具 `subscribers:configure` 的帳號開啟「接受訂閱申請」，保持「允許寄送訂閱服務信件」關閉（`newsletterEmailEnabled=false`，升級預設）。查看使用 `subscribers:view`；一般站台設定權限不能繞過此限制。

收集需要正常 DB、真實 CAPTCHA 與限流；不要求 Resend key、From、Reply-To、privacy transport 信箱或 token secret。申請仍泛化 202，保存 PENDING；不簽 token、不呼叫 provider。寄信開啟但設定缺漏時仍採延後收集。

在訂閱服務設定輸入 30–365 的整數保存天數（預設 180）。延後新申請鎖定當時政策及絕對期限，重複提交不延長；一般線上維持 30 天；改版前的 legacy 申請在寄信就緒前不清除，就緒後起算 30 天。舊 PENDING 只有讀者依新版說明重提後才記錄延後來源與聲明；尚未起算保存期者視為新一輪，已起算者原期限不延長；CONFIRMED 不降級。公開表單與 `/privacy` 提供 `/#footer-contact` 聯絡入口；未確認不收文章通知。

新管理信申請在寄信關閉／未就緒時不可用；已有有效確認、管理或取消憑證仍可使用。確認時同時檢查 token 與當輪申請期限。

## 1. 啟用前阻斷條件

準備對外寄信前，完成下列項目並保持 `newsletterEmailEnabled=false`；單純收集可依上節獨立啟用：

- 透過部署 `/wizard` 或等效機密管理流程取得 Resend sending domain、
  `RESEND_API_KEY`、`NEWSLETTER_FROM_EMAIL`、`NEWSLETTER_REPLY_TO_EMAIL`、
  `NEWSLETTER_PRIVACY_EMAIL`、`NEWSLETTER_TEST_EMAIL`、至少 32 字元的
  `NEWSLETTER_TOKEN_SECRET` 與獨立 `CRON_SECRET`。
- Resend From 使用已驗證子網域；Reply-To 與 privacy mailbox 都有人監看，且 privacy mailbox
  與寄件地址不同。關閉 provider 的 open/click tracking，HTML 與 plain-text 測試信不得含
  tracking pixel 或使用者識別 query。
- 同時設定 build-time `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`，以及 server-only
  `RECAPTCHA_SECRET_KEY`、`RECAPTCHA_ALLOWED_HOSTNAMES`；確認正式環境不能啟用測試替身。
- 人工開啟 rendered `/privacy`，核對本環境的 provider、mailboxes、生效日與版本；在部署紀錄
  寫下 reviewer 與 review date。不得把 mailbox 密碼或 API key 寫入審閱紀錄。
- 安裝並驗證每 5 分鐘 maintenance Cron，確認能觀測最近一次成功與 aggregate counts。

## 2. 備份與 pre-migration 證據

1. 保持 `showNewsletter=false`，停止任何舊公開寫入入口。
2. 將 Subscriber 備份到加密且限制存取的儲存位置；禁止放進 Git 或一般部署 log。
3. 保存以下 count checksum 與 migration 前狀態，不輸出 Email／姓名：

   ```sql
   SELECT count(*) AS subscriber_count FROM "Subscriber";
   SELECT count(*) FILTER (WHERE "name" IS NOT NULL) AS rows_with_name FROM "Subscriber";
   ```

4. 記錄資料庫備份檔的加密 checksum 與 restore 測試結果。這是復原證據，不代表可以把已清除的
   姓名重新寫回新生命週期。

### 加密備份與隔離 restore 操作

既有 `scripts/backup-db.sh` 只產生 gzip，不符合本次切換的加密要求。切換備份需在互動式 shell 使用已核准的 GnuPG，以 pinentry 輸入不記錄於 shell history 的 passphrase；輸出路徑必須位於限制存取的備份儲存。下列資料流不會把未加密 dump 寫到磁碟：

```bash
set -euo pipefail
command -v gpg >/dev/null || { echo '缺少已核准的 gpg，停止切換' >&2; exit 1; }
DB_CONTAINER=$(docker ps --format '{{.Names}}' | grep -E '(^|_)blog_db$' | head -n1)
BACKUP_DIR=/var/backups/lin_blog-cutover
BACKUP_PATH="$BACKUP_DIR/newsletter-precutover-$(date -u +%Y%m%dT%H%M%SZ).sql.gz.gpg"
sudo install -d -m 700 "$BACKUP_DIR"
sudo chown "$(id -u):$(id -g)" "$BACKUP_DIR"
docker exec "$DB_CONTAINER" sh -c 'exec pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  | gzip \
  | gpg --symmetric --cipher-algo AES256 --output "$BACKUP_PATH"
chmod 600 "$BACKUP_PATH"
test -s "$BACKUP_PATH"
sha256sum "$BACKUP_PATH"
```

在 staging 主機使用相同 PostgreSQL major version 啟動不映射 host port、沒有外部網路的暫存容器；只把解密串流灌入該獨立 DB。不得把這段改成寫回來源 `blog_db`：

```bash
set -euo pipefail
DB_CONTAINER=$(docker ps --format '{{.Names}}' | grep -E '(^|_)blog_db$' | head -n1)
SOURCE_ROLE=$(docker exec "$DB_CONTAINER" printenv POSTGRES_USER)
SOURCE_DB=$(docker exec "$DB_CONTAINER" printenv POSTGRES_DB)
RESTORE_CONTAINER=lin-blog-newsletter-restore-check
docker rm -f "$RESTORE_CONTAINER" >/dev/null 2>&1 || true
docker run --detach --rm --name "$RESTORE_CONTAINER" --network none \
  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_USER="$SOURCE_ROLE" -e POSTGRES_DB="$SOURCE_DB" \
  postgres:16-alpine
trap 'docker rm -f "$RESTORE_CONTAINER" >/dev/null 2>&1 || true' EXIT
until docker exec "$RESTORE_CONTAINER" pg_isready -U "$SOURCE_ROLE" -d "$SOURCE_DB" >/dev/null; do sleep 1; done
gpg --decrypt "$BACKUP_PATH" \
  | gunzip \
  | docker exec -i "$RESTORE_CONTAINER" psql -v ON_ERROR_STOP=1 -U "$SOURCE_ROLE" -d "$SOURCE_DB"
docker exec -i "$RESTORE_CONTAINER" psql -v ON_ERROR_STOP=1 -U "$SOURCE_ROLE" -d "$SOURCE_DB" <<'SQL'
SELECT count(*) AS subscriber_count FROM "Subscriber";
SELECT count(*) FILTER (WHERE "name" IS NOT NULL) AS rows_with_name FROM "Subscriber";
SQL
docker rm -f "$RESTORE_CONTAINER"
trap - EXIT
```

此處只查 legacy 已存在的欄位，讓尚未部署 lifecycle schema 的備份也能驗證。將 restore 的 `subscriber_count`／`rows_with_name` 與來源同時點 aggregate 比對，記錄 encrypted checksum、PostgreSQL image digest 與結果。刪除暫存容器不等於完成正式 restore；正式環境只保留加密備份，passphrase 由既有機密管理流程保存。

### 還原備份後重做個資刪除

備份可能含有之後已依當事人要求永久刪除的訂閱者，還原會讓這些資料回來。稽核紀錄也會一併退回備份時間點，
所以**清單必須在還原前**從現行資料庫取出。不要依備份時間篩選：清單上的識別碼都曾被刪除，多刪不會誤傷，
時間或時區填錯卻會漏人。

```sql
SELECT "resourceId", "createdAt" FROM "AuditEvent"
WHERE "action" = 'newsletter.subscription_erased'
ORDER BY "createdAt";
```

用下面的 SQL 重刪不會補寫稽核紀錄，還原後的資料庫不再有這些刪除的紀錄。取出的清單必須保留到
相關備份全部輪替完畢，之後再次還原時要沿用。

清單只有訂閱識別碼與時間，不含 Email。還原後、重新開放網站與寄信之前，依清單刪除；
寄送工作與補寄名單由外鍵一併移除：

```sql
DELETE FROM "Subscriber" WHERE "id" IN ('<識別碼 1>', '<識別碼 2>');
```

刪除筆數少於清單筆數是正常的：其餘的識別碼不在這份備份裡。現行資料庫已無法讀取時，清單無法重建，
須改依隱私聯絡信箱的刪除要求紀錄逐筆核對。稽核紀錄保存 365 天。

## 3. Migration 與 legacy 資料驗證

部署 nullable-safe 程式與 additive migration，然後執行：

```bash
docker exec blog_app node node_modules/prisma/build/index.js migrate deploy
```

原始 lifecycle migration 會把 legacy rows 以同一固定時間轉為 `PENDING`、寫入目前 consent version、清除姓名，
且不建立 `confirmedAt` 或自動寄信。以 aggregate 查詢核對：

```sql
SELECT "status", count(*) FROM "Subscriber" GROUP BY "status" ORDER BY "status";
SELECT count(*) FROM "Subscriber" WHERE "name" IS NOT NULL;
SELECT count(DISTINCT "requestedAt") FROM "Subscriber";
SELECT count(*) FROM "Subscriber" WHERE "confirmedAt" IS NOT NULL;
SELECT count(*) AS delivery_jobs FROM "NewsletterDeliveryJob";
SELECT count(*) AS backfill_batches FROM "NewsletterBackfillBatch";
```

`20261222000000_restart_legacy_newsletter_retention` 接著把未曾重提的 legacy `PENDING` 之 `requestedAt` 改為套用當下（UTC），使 30 天保存期從部署日重新起算；已確認、已取消及新版輪次不變。`20261222010000_hold_legacy_newsletter_retention` 再把這些申請標記為 `retentionHeld=true`，寄信就緒前不清除：

```sql
SELECT count(*) AS held FROM "Subscriber" WHERE "retentionHeld";
```

寄信開關開啟且設定齊備後，下一輪 maintenance 會一次解除標記並起算 30 天。**短暫開啟寄信做測試也會觸發起算，關閉後不會停止計時。** 寄信不會自動通知這些申請者，請在 30 天內決定如何處理。

後續 #59 additive migrations 新增可為 NULL 的輪次快照、預設關閉的寄信開關，以及僅 ADMIN 的 configure 權限；不修改原 lifecycle migration、不替 legacy 回填補寄資格。

第一輪 retention 執行前，一般線上與已解除暫緩的 legacy `PENDING` 會從 `requestedAt` 起保存 30 天；延後新申請則依當輪政策快照的絕對期限清理；若 confirmation 工作已有首次可能被 provider 接受的時間，另以該時間後 30 天為上限，取較早者。成功以實際接受時間建立錨點；UNKNOWN 或 lease 到期以最早保存的 attempt 時間建立，仍不代表 provider 接受、讀者收到或已確認，
重送確認信不得延長此期限。不得對轉換資料批次寄送確認信。

## 4. 每 5 分鐘 Maintenance Cron

正式主機使用版控內的 `scripts/run-maintenance.sh` 與
`ops/cron/lin-blog-maintenance.cron.example`。以部署帳號執行，不需要 root。
先建立不進版控、只有部署帳號可讀的設定：

```bash
install -d -m 700 ~/.config/lin-blog
install -m 600 /dev/null ~/.config/lin-blog/maintenance.env
nano ~/.config/lin-blog/maintenance.env
```

內容只放在主機：

```env
CRON_SECRET="replace-with-runtime-secret"
LIN_BLOG_BASE_URL="http://127.0.0.1:3100"
```

先手動執行一次，成功後才把範例檔的內容加入部署帳號的 crontab：

```bash
( set -a; . ~/.config/lin-blog/maintenance.env; exec /var/www/products/lin_blog/scripts/run-maintenance.sh )
crontab -e
```

端點以 `Authorization: Bearer <CRON_SECRET>` 驗證，secret 不得放 URL。未設定時回 500，錯誤 secret
回 401。每次執行以共同 clock 處理排程文章、365 天 audit purge、依當輪期限快照的 pending purge 與過期
credential cleanup，並執行持久化寄信工作；`deliveryAccepted` 只代表 provider 接受，不是送達或確認。工作互相隔離，response/log 只含 aggregate counts 與固定 failed job 代號。任一工作失敗時其餘工作仍會執行，但端點回 500，`run-maintenance.sh` 以非零狀態結束。

以 `journalctl -t lin-blog-maintenance` 查看每次結果與時間，並監看 `maintenance.run_complete`；若最近成功時間超過 10 分鐘，
先檢查 cron service、401／500、容器可達性、runtime secret 是否一致，再檢查個別 failed job。

### 持久化寄信執行

公開 HTTP 不呼叫 provider。新線上申請與工作原子保存；未設定寄信的延後申請不自動建工作。每輪初次確認去重，合法重寄至少相隔 10 分鐘。dispatch 才簽發確認 24 小時／管理 30 分鐘的憑證；重用未過期 token 不延長期限。

Worker 採 DB lease，預設每日 80／每月 2,400 封，UTC 重置；未知結果保守佔用名額。全域前次 HTTP 完成後至少間隔一秒，單件 timeout 5 秒，每次最多 10 attempt／20 秒。配額不足等待下個允許週期；不自動購買額度，也不涵蓋同帳號其他應用的用量。

在 `/admin/subscribers` 查閱工作 aggregate 與最近 worker 完成時間。`ACCEPTED` 僅指 provider 接受；`UNKNOWN` 可能已寄出，不能直接換 key 重寄。401／403 暫停同配置，只放行管理者測試；429 依 Retry-After 等待。符合原訊息與期限條件時採有限重試；否則保留診斷代號並核對 dashboard，依下方核對流程結案。

SENDING 表示已取得寄送開始授權，可能即將或正在傳輸。關閉開關及確認／取消在同一資料鎖下協調：已有有效授權先完成，mutation 才回報成功；等待不佔用 DB transaction。送前再檢查 lease、期限與剩餘預算；已確定尚未發送但預算不足者撤回預留、保留待辦。詳見 [ADR 0007](../adr/0007-newsletter-persistent-delivery.md)。

## 5. Staging 驗證

- 驗證 Email-only 申請回 `202`，公開回應不揭露 Email 是否存在；`400/429/500/503` 符合固定矩陣。
- 從信件 URL fragment 取 token，確認 GET 不 mutation、不把 fragment 傳到伺服器；明確 POST 後才
  `PENDING → CONFIRMED`，姓名只在此時選填。
- 申請 30 分鐘管理信、兩步驟明確取消，再以相同 Email 重新申請；舊 token 不得覆寫較新狀態。
- 檢查 Resend HTML/plain-text、已驗證 From、monitored Reply-To、無 open/click tracking。
- 模擬 provider failure；已回傳的泛化 `202` 不變，僅出現無 PII 的固定失敗事件。
- 驗證 `/admin/subscribers` 預設 `CONFIRMED`、三狀態 counts/filter、confirmed growth 與無名單 mutation/export；開關設定須 configure 權限、同源與稽核。
- 搜尋 response/log，確認沒有完整 Email、姓名、原始 IP、User-Agent、token/hash、provider payload、
  message id、Email subject 或 body。

## 6. 啟用與監看

寄信需第 1～5 節有相應證據，再由管理者開啟 `newsletterEmailEnabled`；收集依「先收集、不寄信」條件獨立啟用。啟用後觀測：

- acquisition `accepted`、寄送工作待辦／已接受／失敗／結果不明、confirmed、unsubscribed 固定事件；
- 三個狀態 aggregate counts、confirmed growth、pending 當輪期限邊界與 maintenance 最近成功；
- Resend dashboard 的退信／complaint（本期尚無 webhook，需人工處理並另立變更）。

## 7. 故障與 forward-fix

任何 lifecycle、privacy、provider、Cron 或 metrics 驗證失敗時：

1. provider 故障先關閉 `newsletterEmailEnabled` 阻止後續寄送，必要時另關 `showNewsletter` 停止新 acquisition；已有有效確認／管理／取消連結仍可使用。已有有效 SENDING 授權時，關閉／確認／取消操作會在交易外等待工作結束才回報生效；清理略過有效授權。已取得寄送授權的信無法承諾撤回。
2. 保存 aggregate 診斷、部署版本與失敗工作代號；不得複製 PII、token 或 Email body 到 ticket/log。
3. 採 forward-fix 修正設定或程式後重新走 Staging 驗證。provider 故障不應改寫已保存的生命週期。
4. 不逆轉已完成的姓名清除、不回復「未確認即可寄送」的舊語意，也不直接 down migration。
5. 可退回 v1.6.1 映像而不還原資料庫：公開頁、登入、文章與設定正常，但後台訂閱者清單無法讀取，因為舊版要求姓名必填。
   2026-12-22 以 v1.6.1 映像接升級後的拋棄式資料庫實測。

若用途、寄送範圍、接收者或保存政策有實質擴張，必須 bump 共用 consent version，將目前
`CONFIRMED` 安全轉回 `PENDING` 並重新確認；純文字／排版修正不需使有效同意失效。

### 過期憑證與寄送冷卻

確認與管理憑證到期後立即失效。若到期前曾重寄，Cron 會保留憑證中繼資料至
最近一次寄送申請滿 10 分鐘，再於後續排程清除，避免清理提早解除冷卻。
這不延長 token 有效期或 PENDING 的當輪保存期限。

更換 `NEWSLETTER_TOKEN_SECRET` 後，冷卻期間仍抑制寄送；符合重寄條件時，
若新 secret 無法重建與資料庫 hash 相符的 token，系統會原子換發並保存新憑證。

## 管理者測試與本地預算（#62）

1. 在正式主機環境設定 `NEWSLETTER_TEST_EMAIL` 為管理者可人工核對的固定測試信箱，依部署程序重建容器使環境生效；不在 API 或畫面輸入收件人。缺少此設定只阻擋測試與補寄準備，不阻擋已配置的讀者服務信。
2. 進入「訂閱管理」，確認 KEY 齊備、寄信開啟、最近背景執行時間。設定只顯示缺少／無效的 KEY 名稱，不顯示秘密或完整配置。
3. `subscribers:configure` 可設定本地正整數日／月／補寄日預算，預設 80／2,400／60，補寄日預算不得高於全站日預算。UTC 日／月重置；修改預算不重置目前用量，也不會升級 provider 帳號。本地數字不包含同 provider 帳號的其他應用或 dashboard 寄件，須另核對帳號限制。
4. `subscribers:send` 才能提出管理者測試；新增權限預設僅授 ADMIN。測試使用同一持久化 worker、速率與配額，不建立訂閱關係，也不含訂閱 token。重複點擊沿用同配置尚未結束的測試工作。
5. 提出後先顯示待寄送；等待每 5 分鐘 maintenance 後按「重新整理測試狀態」。服務商接受不是到信證明，必須人工查看收件與垃圾郵件，實際回覆測試信確認 Reply-To。
6. 補寄開始／恢復的準備條件為寄信開啟、配置完整，且相同配置／模板在最近 24 小時內有服務商接受紀錄。更換金鑰、From、Reply-To、測試信箱或模板後舊證據立即失效。這項時間條件不會讓已開始的多日批次每天失效；批次操作見下方 #65。

測試失敗不應以人工寫入「已接受」取代驗證；結果不明須依後續安全核對流程處理。關閉寄信後既有有效讀者連結仍可使用。

## 安全重試與結果核對（#63）

- 暫時失敗以前次失敗後 5 分鐘、30 分鐘、2 小時退避，最多 4 次（含首次）。429 同時遵守 Retry-After；401／403（含寄件網域未通過驗證）暫停目前配置。更換 key 等配置變更會解除原配置暫停；若只在服務商端修正（例如完成網域驗證），請提出管理者測試信，測試被接受後自動恢復，測試失敗則維持暫停且不消耗讀者工作。兩者都不會自動為舊失敗工作更換 key。
- 結果不明可能已被服務商接受；第一次 UNKNOWN 會立即以該 logical job 最早 attempt 鎖定保存期限，並只在首次 attempt 後 23 小時內、原 token／申請未到期且配置／模板／收件人未改變時，以原 key 和完全相同訊息重試。所有 HTTP attempt 仍共用速率控制。先不明後遭拒絕，仍不能證明先前未接受，預算繼續保留。
- 程序中斷後，lease 到期才回收為結果不明並安排有限重試；逾時不能直接建立新 key。重試取得接受證據時，若先前曾結果不明，保存期限保守採首次 attempt 為最早可能接受時間，不因較晚重試延長。
- 在「寄送重試與核對」逐筆查看用途、工作識別、首次 attempt、次數與最早重試時間。`subscribers:send` 可安排符合條件的原工作重試；操作仍重新檢查目前狀態，不提前原退避或繞過 provider 暫停。沒有「全部重寄」。
- 超過安全期限、憑證到期或訊息變更時，先以工作識別與時間查核服務商紀錄；需要停止時選「核對後結案」，明確確認已核對。結案只停止重試，不寫成送達、provider 接受或 CONFIRMED，未知名額保守保留。一般讀者仍能按既有流程提出合法新請求，管理員不可直接替不合格資料換 key 寄送。
- 完成工作最多保存 30 天最小中繼資料，由獨立 maintenance 清理；申請清除透過外鍵同步刪除相依工作。未結案 UNKNOWN 不偽裝成完成；任何重試、暫停與核對不延長申請期限。

## 延後確認補寄預覽（#64）

- 具 `subscribers:send` 權限的管理員可在「延後確認補寄預覽」產生快照；寄信未就緒仍能查看缺少設定、開關及近期測試阻斷條件。
- 快照固定伺服器截止時間、規則版本與當輪候選，效期 30 分鐘。只接受新版延後確認聲明、仍待確認且至少剩餘 24 小時的申請；舊來源、不足期限、已確認／取消、已有初次寄送或待辦工作均分列排除。初次寄送證據保留於當輪，工作中繼資料清理不會使同輪重新取得補寄資格。
- 預覽不簽 token、不消耗名額、不建立可執行批次。`POST /api/admin/subscribers/backfill/preview` 僅接受空物件；`GET` 以伺服器預覽 id 讀取，逾期回傳 409。開始時仍須重新核對，候選可減少，不會加入截止後的新輪次。
- 預估以每日補寄預算計算最低有額度日：500 筆／60 封需至少 9 日。畫面顯示 UTC 日／月剩餘額度及重置時間；其他服務信、月額度與申請到期均可能影響，不能視為完成日期承諾。
- 過期快照由獨立 maintenance 每次最多清理 500 筆，失敗不阻擋排程文章；刪除訂閱關係會同步移除候選引用。

## 管理員手動批次（#65）

1. 完成管理者測試與人工收件核對後，產生補寄預覽，核對六類統計、UTC 預算與有效時間。按「開始補寄」只使用這份伺服器快照；重複點擊返回同批次，開始時重新核對後顯示實際納入與略過數。
2. 批次工作與讀者服務信使用相同 Cron、lease、token、idempotency key 及重試規則。即時確認／管理信優先；補寄另受日預算（預設 60）及全站日／月剩餘額度限制，UTC 重置後由下一次 Cron 繼續。關閉收集不撤銷已授權批次。
3. 查看待寄、處理中、Provider 已接受、可重試、結果不明、失敗、取消與到期。Provider 接受不等於送達或 CONFIRMED，讀者必須明確確認。最近進度超過 15 分鐘未推進會提示核對 Cron、配額及設定；按「重新整理批次進度」讀取最新狀態。
4. 「暫停批次」停止未開始工作；「恢復批次」須重新通過目前配置最近 24 小時的測試證據，並重查期限與輪次。執行中的批次不因證據自然滿 24 小時每天停止；配置改變時，在下次準備該批次工作時暫停，需重新測試及恢復。
5. 「取消批次」須勾選理解在途信件不可撤回。取消不改寫訂閱關係，不取消已發出的有效連結，不恢復未知名額。關閉寄信總開關停止所有後續呼叫；已在途傳輸依原協調規則完成。
6. 需要重試時在「寄送重試與核對」逐筆沿用 #63，不能換 key 全部重寄。暫停／取消不延後個資或工作清理。工作建立後立即移除預覽的讀者引用；清理工作時只留下批次狀態計數，沒有 Email、token 或輪次識別。

`GET /api/admin/subscribers/backfill/batches` 需 view 權限，回傳最近 20 個 aggregate；帶 `id` 讀單筆。`POST` 需 send 與同源：`{"action":"start","previewId":"…"}` 或 `{"action":"pause|resume|cancel","id":"…"}`（action 必須擇一）。操作者由 session 取得。409 表示預覽／狀態或準備條件已改變，應重新整理，不以改 DB 的方式繞過。

## 8. 正式切換檢核表

每項證據都記錄執行環境、操作者、UTC 時間與結果；紀錄只放 aggregate、版本及固定代號。下列外部步驟尚未由本次本機實作執行，不能預先勾選或以單元測試代替。

### 發行物與主機差異

- [ ] 由已通過 CI 的 commit 建置 image，保存 commit SHA 與 registry `RepoDigest`；部署時以 immutable digest 選取 artifact，不只依 tag。
- [ ] 將目標版本 `docker-compose.yml`／部署腳本與主機版本做 diff，確認 app 傳入 Newsletter、reCAPTCHA、`CRON_SECRET` 與 site URL 的 runtime／build-time 邊界；不得用舊主機 Compose 啟動新 image。
- [ ] 記錄 `docker compose config` 的結構性差異，輸出前遮蔽 secret；確認資料庫仍不對公網開放，app 維持既有反向代理路徑。

### 備份、schema 與舊資料

- [ ] 在 staging 建立加密備份，保存限制存取的 checksum，實際 restore 到獨立資料庫並執行 aggregate 核對；正式切換前再建立同等級備份。備份不得進 Git、一般 log 或工單附件。
- [ ] 停止舊 Newsletter 公開寫入後再取得 pre-migration counts；部署期間保持新舊程式都能讀取 additive／nullable schema，完成 migration 與新程式健康檢查後才恢復收集。
- [ ] 明確記錄 legacy migration 固定把 `requestedAt` 設為 **2026-09-05 00:00:00 UTC**；原始 30 天期限為 **2026-10-05 00:00:00 UTC**。2026-12-22 已決策保留：由 `20261222000000_restart_legacy_newsletter_retention` 從套用當下重新起算 30 天，不修改原 migration。再由 `20261222010000_hold_legacy_newsletter_retention` 暫緩至寄信就緒才起算。記錄 `retentionHeld` 筆數，以及寄信首次就緒的時間與其後 30 天的清除日。
- [ ] migration 後核對 status counts、姓名為零、唯一 `requestedAt` 數及 `confirmedAt` 為零；legacy 沒有延後聲明，不得進補寄預覽或批次。

### Scheduler、服務準備與啟用

- [ ] 將 app 與 `~/.config/lin-blog/maintenance.env` 的 `CRON_SECRET` 設為同一個實際隨機值，限制檔案權限；確認各帳號的 crontab、`/etc/cron.d`、systemd timer 及外部 scheduler 沒有重複呼叫者。
- [ ] 手動執行一次 maintenance，再觀察至少兩次每 5 分鐘排程；最近成功不得超過 10 分鐘，文章排程、保留清理及寄信工作須各自隔離。
- [ ] 先在無寄信模式驗證主站、登入、文章、排程與後台，再依第 5 節完成受控 provider failure；實際寄送只用固定 `NEWSLETTER_TEST_EMAIL`。
- [ ] 驗證 Resend 網域、DKIM／SPF／DMARC 與追蹤關閉。暫停公開 acquisition，確認沒有可執行的讀者／批次工作後，在**目標環境**受控開啟寄信，只建立固定 `NEWSLETTER_TEST_EMAIL` 測試工作；staging 證據不得代替 production 證據。
- [ ] 實際檢查收件匣與垃圾信並回覆 Reply-To，取得該目標環境同配置 24 小時內的 provider accepted 證據。若不立即切換，測試後重新關閉寄信；測試證據不授權補寄。
- [ ] 只有上述證據與人工審閱齊備，才可在目標環境讓寄信保持開啟並恢復 acquisition。另產生新的預覽並由管理員明確開始批次，不對 legacy 或預覽截止後資料寄送。

### Forward-fix 與回復驗證

- [ ] 預先演練關閉 `newsletterEmailEnabled`；若 acquisition 本身有問題才另關 `showNewsletter`。記錄在途工作無法撤回、UNKNOWN 保守佔用額度的處理方式。
- [ ] 回復只使用已驗證可啟動的前一個 immutable image；保留 additive schema，以 forward-fix 修正，不執行破壞性 down migration，也不恢復已清除姓名。
- [ ] 回復後重跑健康檢查、無寄信主流程、maintenance 與 aggregate 核對；若新資料已寫入，先確認舊程式能安全忽略新欄位與狀態。

本機受控測試的完整對照見 [#58 驗收證據](../knowledge/newsletter-production-readiness/acceptance-evidence.md)。該文件會將 staging restore、正式 DNS、真實收信、host scheduler 與正式啟用維持為「未驗證」，直到有對應環境證據。
