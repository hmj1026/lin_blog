# Newsletter Double Opt-in 部署與維運 Runbook

本文件是 `add-newsletter-consent-lifecycle` 的部署 SSOT。適用於 Email-first 的
`PENDING → CONFIRMED → UNSUBSCRIBED` 流程；本期不含 campaign、批次寄信、一般個資刪除、
bounce／complaint webhook 或 outbox。本變更取代 `add-newsletter-integration` 的立即訂閱、
可識別重複 Email、GET mutation 與 CSV 匯出衝突契約。所有範例只使用 placeholder，正式值不得
寫入版控或日誌。

## 1. 啟用前阻斷條件

完成下列項目前一律保持 `showNewsletter=false`：

- 透過部署 `/wizard` 或等效機密管理流程取得 Resend sending domain、
  `RESEND_API_KEY`、`NEWSLETTER_FROM_EMAIL`、`NEWSLETTER_REPLY_TO_EMAIL`、
  `NEWSLETTER_PRIVACY_EMAIL` 與至少 32 字元的 `NEWSLETTER_TOKEN_SECRET`。
- Resend From 使用已驗證子網域；Reply-To 與 privacy mailbox 都有人監看，且 privacy mailbox
  與寄件地址不同。關閉 provider 的 open/click tracking，HTML 與 plain-text 測試信不得含
  tracking pixel 或使用者識別 query。
- 同時設定 build-time `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`，以及 server-only
  `RECAPTCHA_SECRET_KEY`、`RECAPTCHA_ALLOWED_HOSTNAMES`；確認正式環境不能啟用測試替身。
- 人工開啟 rendered `/privacy`，核對本環境的 provider、mailboxes、生效日與版本；在部署紀錄
  寫下 reviewer 與 review date。不得把 mailbox 密碼或 API key 寫入審閱紀錄。
- 安裝並驗證每 5 分鐘 maintenance Cron，確認能觀測最近一次成功與 aggregate counts。

## 2. 備份與 pre-migration 證據

1. 保持 Newsletter 關閉，停止任何舊公開寫入入口。
2. 將 Subscriber 備份到加密且限制存取的儲存位置；禁止放進 Git 或一般部署 log。
3. 保存以下 count checksum 與 migration 前狀態，不輸出 Email／姓名：

   ```sql
   SELECT count(*) AS subscriber_count FROM "Subscriber";
   SELECT count(*) FILTER (WHERE "name" IS NOT NULL) AS rows_with_name FROM "Subscriber";
   ```

4. 記錄資料庫備份檔的加密 checksum 與 restore 測試結果。這是復原證據，不代表可以把已清除的
   姓名重新寫回新生命週期。

## 3. Migration 與 legacy 資料驗證

部署 nullable-safe 程式與 additive migration，然後執行：

```bash
docker exec blog_app node node_modules/prisma/build/index.js migrate deploy
```

此 migration 會把 legacy rows 以同一固定時間轉為 `PENDING`、寫入目前 consent version、清除姓名，
且不建立 `confirmedAt` 或自動寄信。以 aggregate 查詢核對：

```sql
SELECT "status", count(*) FROM "Subscriber" GROUP BY "status" ORDER BY "status";
SELECT count(*) FROM "Subscriber" WHERE "name" IS NOT NULL;
SELECT count(DISTINCT "requestedAt") FROM "Subscriber";
SELECT count(*) FROM "Subscriber" WHERE "confirmedAt" IS NOT NULL;
```

第一輪 retention 執行前，legacy／新建但未確認的 `PENDING` 會從原始 `requestedAt` 起保存 30 天；
重送確認信不得延長此期限。不得對轉換資料批次寄送確認信。

## 4. 每 5 分鐘 Maintenance Cron

正式主機使用版控內的 `scripts/run-maintenance.sh` 與
`ops/cron/lin-blog-maintenance.cron.example`。先建立不進版控、root-only 的設定：

```bash
sudo install -d -m 700 /etc/lin-blog
sudo install -m 600 /dev/null /etc/lin-blog/maintenance.env
sudoedit /etc/lin-blog/maintenance.env
```

內容只放在主機：

```env
CRON_SECRET="replace-with-runtime-secret"
LIN_BLOG_BASE_URL="http://127.0.0.1:3100"
```

安裝並確認排程：

```bash
sudo install -m 644 ops/cron/lin-blog-maintenance.cron.example /etc/cron.d/lin-blog-maintenance
sudo systemctl reload cron
sudo /bin/bash -c 'set -a; . /etc/lin-blog/maintenance.env; set +a; /var/www/products/lin_blog/scripts/run-maintenance.sh'
```

端點以 `Authorization: Bearer <CRON_SECRET>` 驗證，secret 不得放 URL。未設定時回 500，錯誤 secret
回 401。每次執行以共同 clock 處理排程文章、365 天 audit purge、逾 30 天 pending purge 與過期
credential cleanup；工作互相隔離，response/log 只含 aggregate counts 與固定 failed job 代號。

監看 `/var/log/lin-blog-maintenance.log` 與 `maintenance.run_complete`；若最近成功時間超過 10 分鐘，
先檢查 cron service、401／500、容器可達性、runtime secret 是否一致，再檢查個別 failed job。

## 5. Staging 驗證

- 驗證 Email-only 申請回 `202`，公開回應不揭露 Email 是否存在；`400/429/500/503` 符合固定矩陣。
- 從信件 URL fragment 取 token，確認 GET 不 mutation、不把 fragment 傳到伺服器；明確 POST 後才
  `PENDING → CONFIRMED`，姓名只在此時選填。
- 申請 30 分鐘管理信、兩步驟明確取消，再以相同 Email 重新申請；舊 token 不得覆寫較新狀態。
- 檢查 Resend HTML/plain-text、已驗證 From、monitored Reply-To、無 open/click tracking。
- 模擬 provider failure；已回傳的泛化 `202` 不變，僅出現無 PII 的固定失敗事件。
- 驗證 `/admin/subscribers` 預設 `CONFIRMED`、三狀態 counts/filter、confirmed growth 與無 mutation/export。
- 搜尋 response/log，確認沒有完整 Email、姓名、原始 IP、User-Agent、token/hash、provider payload、
  message id、Email subject 或 body。

## 6. 啟用與監看

只有第 1～5 節全部有證據時，才由管理者開啟 `showNewsletter`。啟用後觀測：

- acquisition `accepted`、Email send attempt/success/failure、confirmed、unsubscribed 固定事件；
- 三個狀態 aggregate counts、confirmed growth、pending 30 天邊界與 maintenance 最近成功；
- Resend dashboard 的退信／complaint（本期尚無 webhook，需人工處理並另立變更）。

## 7. 故障與 forward-fix

任何 lifecycle、privacy、provider、Cron 或 metrics 驗證失敗時：

1. 立即關閉 `showNewsletter`，阻止新 acquisition；confirm／manage／unsubscribe 仍保持可用，保障既有讀者。
2. 保存 aggregate 診斷、部署版本與失敗工作代號；不得複製 PII、token 或 Email body 到 ticket/log。
3. 採 forward-fix 修正設定或程式後重新走 Staging 驗證。provider 故障不應改寫已保存的生命週期。
4. 不逆轉已完成的姓名清除、不回復「未確認即可寄送」的舊語意，也不直接 down migration。

若用途、寄送範圍、接收者或保存政策有實質擴張，必須 bump 共用 consent version，將目前
`CONFIRMED` 安全轉回 `PENDING` 並重新確認；純文字／排版修正不需使有效同意失效。

### 過期憑證與寄送冷卻

確認與管理憑證到期後立即失效。若到期前曾重寄，Cron 會保留憑證中繼資料至
最近一次寄送申請滿 10 分鐘，再於後續排程清除，避免清理提早解除冷卻。
這不延長 token 有效期或 PENDING 的 30 天保存期限。

更換 `NEWSLETTER_TOKEN_SECRET` 後，冷卻期間仍抑制寄送；符合重寄條件時，
若新 secret 無法重建與資料庫 hash 相符的 token，系統會原子換發並保存新憑證。
