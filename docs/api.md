# Lin Blog API 文件

## 概述

所有 API 端點位於 `/api/` 路徑下。回應格式統一為：

```json
// 成功
{ "success": true, "data": { ... } }

// 失敗
{ "success": false, "message": "錯誤訊息" }
```

## 認證

需登入的 API 使用 NextAuth.js Session Cookie 認證。未授權請求回傳 `401`。

登入/登出/Session 交握由 NextAuth 內建路由處理：

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET/POST | `/api/auth/[...nextauth]` | NextAuth 內建處理器（signin/signout/session/callback/csrf 等） | Public（依 NextAuth 內部流程，session 端點需已登入才回傳有效 session） |

---

## 文章 Posts

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/posts` | 取得已發布文章列表 | Public |
| POST | `/api/posts` | 新增文章 | `posts:write` |
| GET | `/api/posts/[id]` | 取得單篇文章（已發布為 Public；未發布需 `posts:write`，無權限一律回 404） | Public / `posts:write` |
| PUT | `/api/posts/[id]` | 更新文章（含版本快照） | `posts:write` |
| PATCH | `/api/posts/[id]` | 局部更新文章（目前僅支援切換 `featured`） | `posts:write` |
| DELETE | `/api/posts/[id]` | 刪除文章 | `posts:write` |
| POST | `/api/posts/batch` | 批次操作 | `posts:write` |
| GET | `/api/posts/export` | 匯出文章（JSON/Markdown） | `posts:write` |
| POST | `/api/posts/import` | 匯入文章 | `posts:write` |
| GET | `/api/posts/[id]/versions` | 取得版本歷史 | `posts:write` |
| GET | `/api/posts/[id]/versions/[vId]` | 取得特定版本 | `posts:write` |
| POST | `/api/posts/[id]/versions/[vId]` | 還原版本 | `posts:write` |

---

## 分類 Categories

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/categories` | 取得分類列表 | Public |
| POST | `/api/categories` | 新增分類 | `categories:manage` |
| PUT | `/api/categories/[id]` | 更新分類 | `categories:manage` |
| DELETE | `/api/categories/[id]` | 刪除分類 | `categories:manage` |

---

## 標籤 Tags

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/tags` | 取得標籤列表 | Public |
| POST | `/api/tags` | 新增標籤 | `tags:manage` |
| PUT | `/api/tags/[id]` | 更新標籤 | `tags:manage` |
| DELETE | `/api/tags/[id]` | 刪除標籤 | `tags:manage` |

---

## 媒體 Uploads

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/uploads` | 取得上傳列表 | `uploads:write` |
| POST | `/api/uploads` | 上傳檔案 | `uploads:write` |
| DELETE | `/api/uploads/[id]` | 刪除檔案 | `uploads:write` |
| GET | `/api/files/[id]` | 取得檔案內容（僅限 `visibility=PUBLIC` 的檔案，否則 403） | Public |
| POST | `/api/uploadthing` | UploadThing 供應商端點（尚未串接，目前為佔位實作，固定回傳 `501` 並提示需設定 `UPLOADTHING_TOKEN`） | Public（佔位） |

---

## 使用者 Users

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/users` | 取得使用者列表 | `users:manage` |
| POST | `/api/users` | 新增使用者 | `users:manage` |
| PUT | `/api/users/[id]` | 更新使用者 | `users:manage` |
| DELETE | `/api/users/[id]` | 刪除使用者 | `users:manage` |

---

## 角色 Roles

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/roles` | 取得角色列表 | `roles:manage` |
| POST | `/api/roles` | 新增角色 | `roles:manage` |
| PUT | `/api/roles/[id]` | 更新角色 | `roles:manage` |
| DELETE | `/api/roles/[id]` | 刪除角色 | `roles:manage` |

---

## 網站設定 Site Settings

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/site-settings` | 取得網站設定 | Public |
| PUT | `/api/site-settings` | 更新網站設定 | `settings:manage` |

---

## 分析 Analytics

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| POST | `/api/analytics/views` | 記錄瀏覽事件（僅計入已發布且非預覽來源的文章） | Public |
| GET | `/api/analytics/stats` | 取得統計數據 | `analytics:view` |

---

## 預覽 Preview

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/preview?slug=...` | 啟用草稿預覽（設定 draft bypass cookie 後重導向至 `/blog/[slug]`，未帶 `slug` 則導向 `/blog`），使該瀏覽器繞過 ISR 快取看到草稿內容 | `posts:write`（無權限重導向至 `/login`） |
| GET | `/api/preview/disable` | 退出草稿預覽（清除 draft bypass cookie 後重導向至首頁） | Public |

---

## Newsletter 訂閱

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| POST | `/api/newsletter/subscribe` | Email-only 申請；body `{email,captchaToken,retentionDays?}`，可選保存上限為 30–365 整數且只能縮短伺服器政策；缺省時另以舊表單的 180 天為上限。接受時固定 `202`，不揭露 Email 狀態；寄信關閉或設定缺漏時保存延後申請，零 token／provider 呼叫；完整設定且開啟時，申請與寄送工作在同一交易保存；由 maintenance 統一寄送 | Public（限流 + CAPTCHA） |
| POST | `/api/newsletter/confirm` | body `{token,name?}`；持有效 confirmation token 明確確認，姓名只在此選填；有效重播維持成功 | Public |
| POST | `/api/newsletter/manage-request` | body `{email,captchaToken}`；寄信就緒時泛化 `202`，只有目前 `CONFIRMED` 才原子排入短效管理信工作；收集或寄信關閉／未就緒回泛化 `503` | Public（限流 + CAPTCHA） |
| POST | `/api/newsletter/unsubscribe` | body `{token}`；持有效 management token 明確取消；不受招募開關或 Email provider availability 阻擋 | Public |

申請／管理申請的狀態碼矩陣為 `202` accepted、`400` 輸入或 CAPTCHA 不合法、`429` 限流
（含 `Retry-After`）、`500` 非預期錯誤、`503` 收集關閉或 CAPTCHA 不可用；管理信另需寄信開啟且設定完整。所有公開失敗訊息均泛化。
確認與管理連結把 token 放在 Email URL fragment（`#token`）；fragment 不會進 HTTP request，頁面在
client 讀取後立即清除，且只在使用者明確操作時以 POST body 送出。四個端點都不以 GET mutation。

---

## 訂閱者 Subscribers（後台）

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/admin/subscribers` | 有界名單；query `q`、`page`、`pageSize`（上限 50）與三種 `status`（預設 `CONFIRMED`）。回傳 safe lifecycle DTO、三狀態 counts 與只按 `confirmedAt` 計算的 7/30 日成長；`Cache-Control: private, no-store` | `subscribers:view`（預設僅 ADMIN） |

| GET | `/api/admin/subscribers/settings` | 讀取 `showNewsletter`、`newsletterEmailEnabled`、`newsletterRetentionDays` 與日／月／補寄日本地預算；禁止共用快取 | `subscribers:view` |
| PATCH | `/api/admin/subscribers/settings` | 嚴格 partial JSON，可更新兩個開關、30–365 天保存政策與正整數 `newsletterDailyLimit`／`newsletterMonthlyLimit`／`newsletterBackfillDailyLimit`；補寄日預算不得高於全站日預算；同源 Origin 與安全稽核 | `subscribers:configure`（預設僅 ADMIN） |

寄信開關預設 false。修改舊 `/api/site-settings` 的 `showNewsletter` 另需 `subscribers:configure` 與同源檢查；舊 API 不接受 `newsletterEmailEnabled` 或 `newsletterRetentionDays`，避免權限旁路。欄位錯誤回 400、未登入 401、權限／來源不符 403、非預期失敗 500。
延後新申請保存伺服器輪次、來源、聲明版本、當時保存天數政策快照與絕對期限；同輪重送不延長期限，一般線上維持 30 天，legacy 於寄信就緒後才起算 30 天；confirmation 工作第一次可能被 provider 接受後另以 30 天為上限，與原期限取較早者。成功以實際接受時間為準；UNKNOWN 或 lease 到期以該 logical job 的最早 attempt 時間保守計算，且不代表已確認或已送達。切換開關、填 key 或重啟不自動補寄。

後台頁另顯示寄送工作 aggregate（待寄、處理中、provider 已接受、失敗、結果不明、略過／到期）與最近 worker 完成時間。暫時錯誤由 #63 依固定退避有限重試；結果不明或不符合安全條件的工作必須由管理員逐筆核對。

`status` 的合法值為 `PENDING | CONFIRMED | UNSUBSCRIBED`；非法或缺省值回到 `CONFIRMED`。

---

## 其他

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/search` | 全站搜尋 | Public |
| GET | `/api/nav` | 取得導覽列分類 | Public |
| GET/POST | `/api/cron/publish-scheduled` | 單一 maintenance orchestrator：排程文章、audit retention、逾期 pending、credential cleanup 與持久化寄信工作（`deliveryAccepted` 為 provider 接受數，非送達數）。需 `Authorization: Bearer <CRON_SECRET>`；回應只含 aggregate counts 與固定 failed job 代號；任一工作失敗回 500，其餘工作仍會執行 | Cron Secret |

---

## 錯誤碼

| 狀態碼 | 說明 |
|--------|------|
| 200 | 成功 |
| 400 | 請求格式錯誤 |
| 401 | 未授權 |
| 403 | 無權限 |
| 404 | 資源不存在 |
| 409 | 資源、準備條件或安全重試狀態已改變 |
| 429 | 請求過多（Rate Limit） |
| 500 | 伺服器錯誤 |

### Newsletter 管理者測試

- `GET /api/admin/subscribers/test`：`subscribers:view`，查看設定齊備、缺少的 KEY、UTC 本地用量／重置時間、最近測試與當前配置的 24 小時準備狀態。只回傳安全 metadata，`private, no-store`。
- `POST /api/admin/subscribers/test`：`subscribers:send` 加同源防護，只接受 `{}`；拒絕指定收件人或內容。202 表示持久化工作已建立／已存在，不代表 provider 接受或到信。收件人固定來自 `NEWSLETTER_TEST_EMAIL`。
- `PATCH /api/admin/subscribers/settings` 的 configure 白名單新增 `newsletterDailyLimit`、`newsletterMonthlyLimit`、`newsletterBackfillDailyLimit`：正整數，補寄日預算不得高於全站日預算。修改不重置用量。

### Newsletter 安全重試與核對

- `GET /api/admin/subscribers/delivery`：`subscribers:view`，最多 50 筆安全工作 DTO，含用途、次數、時間及目前安全重試資格；不含 Email、姓名、憑證或配置秘密。
- `POST /api/admin/subscribers/delivery`：`subscribers:send` 與同源防護；`{ "id": "<job-id>", "action": "retry" }` 只排程原 key，不提前退避。`{ "id": "<job-id>", "action": "close", "providerChecked": true }` 表示已核對後停止重試，不標為送達或確認。過時／不安全狀態回應 409，重複有效操作冪等。
- Maintenance aggregate 新增 `deliveryPurged`，為本次已完成工作中繼資料清除數量。寄信與清理各自隔離錯誤。

### Newsletter 延後確認補寄

- `POST /api/admin/subscribers/backfill/preview`：`subscribers:send` 加同源防護，只接受 `{}`。建立 30 分鐘伺服器快照；回傳六類 aggregate、UTC 日／月剩餘、本地補寄日上限與最低有額度日，不回傳 Email 或候選識別。
- `GET /api/admin/subscribers/backfill/preview?id=<preview-id>`：`subscribers:send`，讀取固定範圍並以目前 readiness 呈現；預覽逾期或版本不符回 409。預覽不簽 token、不建寄送工作、不耗額度。
- `GET /api/admin/subscribers/backfill/batches`：`subscribers:view`，回傳最近 20 個 aggregate 批次；帶 `id` 時讀取單筆。所有回應使用 `private, no-store`。
- `POST /api/admin/subscribers/backfill/batches`：`subscribers:send` 加同源防護。`{"action":"start","previewId":"…"}` 冪等建立固定範圍批次；`{"action":"pause|resume|cancel","id":"…"}` 控制批次。開始／恢復重查配置、近期測試及候選期限，409 表示應重新整理；actor 只取自 session。
- 批次與一般服務信共用 dispatcher、DB lease、idempotency、有限重試與全站日／月額度；一般服務信優先，補寄另受日上限。取消無法撤回在途信，UNKNOWN 不釋放保守額度。
- Maintenance aggregate 的 `previewsPurged` 為本次過期預覽清理數；預覽與寄送中繼資料清理分屬獨立工作，任一失敗不阻擋排程文章或其他維護工作。
