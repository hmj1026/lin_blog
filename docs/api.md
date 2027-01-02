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

後台的寫入端點（POST、PUT、PATCH、DELETE）另需同源 `Origin`，缺少或不符回 `403`。瀏覽器的 `fetch` 會自動帶上；指令稿等其他用戶端需自行帶入站台網址。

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
| POST | `/api/posts/slug-suggestion` | 以 JSON `{ "title": "標題" }`（必填、不可空白）建議可用代稱，回傳 `data.slug`。無法產生時為空字串，儲存前不保留代稱 | `posts:write` |
| GET | `/api/posts/[id]` | 取得單篇文章（已公開為 Public；未發布或未到發布時間需 `posts:write`，無權限一律回 404） | Public / `posts:write` |
| PUT | `/api/posts/[id]` | 直接更新草稿或排程中的文章（含版本快照），回傳 `{id,updatedAt,publishedAt,isPublic}`。公開中的文章一律回 409，見「[未發布的變更](#未發布的變更)」 | `posts:write` |
| PATCH | `/api/posts/[id]` | 局部更新文章（切換 `featured`，或以 `{restore:true}` 從垃圾桶復原）。立即生效，不改變 `updatedAt` 與未發布的變更 | `posts:write` |
| DELETE | `/api/posts/[id]` | 刪除文章 | `posts:write` |
| POST | `/api/posts/batch` | 批次操作；body `{action,postIds}`，`action` 為 `publish`、`draft` 或 `delete`，最多 100 篇 | `posts:write` |
| POST | `/api/posts/[id]/withdraw` | 單篇改回草稿，不需 body；未發布的變更併入文章，並寫入這一篇的活動紀錄。已不是公開狀態時視為成功；無法併入時維持公開並回報原因 | `posts:write` |
| GET | `/api/posts/export` | 匯出文章（JSON/Markdown） | `posts:write` |
| POST | `/api/posts/import` | 匯入文章；覆寫既有文章前先保留版本。需同源 | `posts:write` |
| GET | `/api/posts/[id]/versions` | 取得版本歷史 | `posts:write` |
| GET | `/api/posts/[id]/versions/[vId]` | 取得特定版本；`snapshot` 為封面、封面替代文字、閱讀時間、精選、SEO、分類與標籤；更早的版本沒有 `coverImageAlt` 或整個為 `null` | `posts:write` |
| POST | `/api/posts/[id]/versions/[vId]` | 還原版本，網址與發布狀態不變；回傳因已刪除而略過的 `skippedCategories`、`skippedTags` 名稱與 `warnings`。公開中的文章只放進未發布的變更，見下方說明 | `posts:write` |

文章的新增、更新、匯出與匯入包含 `coverImageAlt`（120 字內，空字串視為未填，前台改用標題）。更新時省略此欄位保留原值；沒有此欄位的舊匯出檔仍可匯入。以覆寫模式匯入沒有此欄位的檔案時，封面沒換就保留原文字，封面換過則清空（與還原版本一致）。控制字元一律拒絕。

內文 `content` 的 `<img>` 可帶 `data-mobile-src`（640px 以下改用的圖片）與正整數的 `data-mobile-width`、`data-mobile-height`。`data-mobile-src` 只接受 `/api/files/<id>`，其他值清理時連同尺寸移除，圖片保留；引用的檔案與一般內文圖片一樣不能刪除。`title` 在前台顯示為圖說。

`publishedAt` 為 `null` 或沒有時間的內容成為 `PUBLISHED` 時，寫入當下時間（取到秒）；新增、更新、發布變更、批次 `publish` 與匯入相同。`DRAFT` 與 `SCHEDULED` 不填，已有時間的不變。更新時省略此欄位保留原值，`null` 才是清空；覆寫匯入沒有時間的檔案（含 `null`）也保留原值。兩者的狀態為 `SCHEDULED` 時，只保留未來的原值，過去的改存 `null`，避免下次排程檢查就公開。

### 行銷工具箱

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/tools` | 列出後台工具 | `posts:write` |
| POST | `/api/tools` | 建立未上架工具；名稱與代稱必填，互動工具不可建立 | `posts:write` |
| GET | `/api/tools/[id]` | 工具、草稿與公開版本 | `posts:write` |
| DELETE | `/api/tools/[id]` | 刪除工具；互動工具不可刪除 | `posts:write` |
| GET | `/api/tools/[id]/draft` | 草稿修訂資訊，沒有草稿時為 `null` | `posts:write` |
| PUT | `/api/tools/[id]/draft` | 儲存 `{content,revision,publicRevision}`；不論是否上架都只寫草稿，不建立版本、不記活動；無草稿時公開版本必填；回傳 `revision`、`baseRevision`、`editorName`、`updatedAt` | `posts:write` |
| DELETE | `/api/tools/[id]/draft` | 捨棄草稿，body `{revision}` | `posts:write` |
| POST | `/api/tools/[id]/draft/publish` | 上架或發布；body `{revision,publicRevision?,confirm?,published?}`；有草稿用草稿，沒有草稿（未上架）用工具資料且公開版本必填；代稱重複在上架條件中指出；`published` 是畫面以為的上架狀態，與實際不同回 412（`PUBLISH_STATE_CHANGED`） | `posts:write` |
| POST | `/api/tools/[id]/unpublish` | 下架；只改公開狀態，保留草稿 | `posts:write` |

工具草稿修訂號不符回 412，公開版本衝突回 428 並以 `X-Public-Revision` 回傳最新版本；確認覆蓋時將該值放入 `confirm`。沒有草稿時公開版本過期回 412，須載入最新後再上架，`confirm` 不能略過。上架條件不符回 400，`problems` 列出欄位與原因。工具類型不可變更。


### 未發布的變更

公開中的文章與案例，修改先存成未發布的變更，每篇最多一份；發布前不影響公開頁、公開 API、搜尋、RSS 與 sitemap。草稿與排程中的文章不使用這些端點。修改型方法需同源；回應一律 `Cache-Control: private, no-store`，且不回傳變更的內容。

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/posts/[id]/draft` | 變更的 `{revision,editorName,updatedAt}`；沒有變更時為 `null` | `posts:write` |
| PUT | `/api/posts/[id]/draft` | 儲存變更；body `{content,revision,publicRevision?}`，`revision` 為目前看到的修訂號（沒有變更時 0），`publicRevision` 為編輯時的公開版本號（文章 `updatedAt` 的毫秒數），沒有變更時必填 | `posts:write` |
| DELETE | `/api/posts/[id]/draft` | 捨棄變更（無法復原）；body `{revision}` | `posts:write` |
| POST | `/api/posts/[id]/draft/publish` | 驗證並發布；body `{revision,confirm?}`，回傳 `{publicRevision,publishedAt,skippedCategories,skippedTags}`，`publishedAt` 是實際寫入的時間。成功時保存發布前的版本、保留舊網址轉址、刪除變更、清除公開快取並寫入活動紀錄 | `posts:write` |

- `content` 的欄位與更新文章相同，省略的欄位沿用變更中的內容，還沒有變更時沿用公開內容。可以尚未填完，發布時才檢查；`status`、`featured` 與作者會忽略。發布時間在未來時回 400，排程只用於首次發布。
- 400：格式不符、缺少 `publicRevision`，或發布時不符發布條件。
- 404：文章不存在或在垃圾桶；沒有變更時捨棄或發布（`revision` 為 0）。
- 409：代稱已被使用、引用的圖片已刪除，或文章目前未公開（`code: "POST_NOT_PUBLIC"`）。須先改正或重新載入，直接重送不會成功。
- 412：變更已被其他人修改、發布或捨棄；同時發布時後者也回 412。重新讀取修訂號後再決定要保留哪一份。
- 428：變更依據的公開內容已經過時（例如匯入覆寫、撤銷合併）。回應標頭 `X-Public-Revision` 是目前的公開版本號，確認後以 `confirm: <版本號>` 重送；期間公開內容又改變會再回 428。
- 429：`PUT` 有獨立的每 5 分鐘 300 次額度。
- 分類或標籤已合併時，讀取與發布改用合併後的項目，不改寫變更；已刪除的在發布時略過並回報名稱。變更中改選的產業已刪除時不能發布。

其他端點遇到公開中或有變更的文章：

- `PUT /api/posts/[id]`：公開中（含排程時間已到）一律回 409、`code: "POST_PUBLIC"`，回應標頭 `X-Published-At` 是目前的發布時間（沒有時省略）；`updatedAt` 不符回 409、`code: "VERSION_CONFLICT"`。
- 還原版本：未公開的文章直接還原，並先保存還原前的內容。公開中的文章須帶 `{draftRevision}`（看到的修訂號，沒有變更時 0，不符回 412），內容取代未發布的變更，公開內容不變；版本沒有保存的欄位沿用公開內容。
- 批次 `draft`：有變更時先保存公開內容的版本，再把變更併入文章並下架。標題、摘要或內容空白，代稱不合法或已被使用，或引用的圖片已刪除時，該篇回 `{ok:false,error:"blocked",reason}`，公開內容與變更都不變。已是草稿或不存在回 `not-applicable`，系統錯誤回 `failed`；各篇互不影響。
- 批次 `delete` 與從垃圾桶復原：變更保留。
- 匯入覆寫：直接更新公開內容並保留變更，之後發布該變更會回 428。會讓有變更的文章下架時略過該篇，並在 `errors` 說明須先發布或捨棄。
- 匯出只含公開內容，不含未發布的變更。

### 實戰案例欄位

新增與更新文章接受下列欄位；更新時省略代表保留原值：

| 欄位 | 說明 |
|------|------|
| `industryId` | 產業識別碼或 `null`；新選的產業須啟用中且未刪除 |
| `metrics` | 最多六筆 `{name,value,period,basis,sourceNote,public}`；`public` 預設 `false`，長度上限依序為 30、20、40、120、300 字 |
| `casePeriod` | 所有指標共用的統計期間（40 字內）或 `null`；有值時優先於指標各自的 `period` |
| `caseCoverImage`、`caseCoverImageAlt` | 案例封面網址與替代文字（120 字內），或 `null` |
| `brandName`、`brandPublic` | 品牌名稱（80 字內）與是否公開，預設不公開 |

- 發布與排程的案例須有產業、標題不含「【範例】」，公開指標須填寫名稱、數值，並有 `casePeriod` 或自己的 `period`；`basis` 與 `sourceNote` 選填。不符回 400。匯入與版本還原套用同一規則。
- `POST /api/posts/batch` 的 `publish` 逐篇檢查，不符者在 `results` 回 `{ok:false,error:"blocked",reason}`。
- 排程時間到了仍不符者維持排程中，原因記在文章上，不影響其他文章。
- 公開回應只有 `caseInfo`（`industry`、公開指標的 `name`、`value`、`period`、`basis`，已公開的 `brandName`、`cover`、`ownCover`、`period`），文章為 `null`。指標的 `period` 是實際顯示的期間；`caseInfo.period` 是案例的資料期間，沒有公開指標時為 `null`。`ownCover` 表示 `cover` 是專用的案例封面。`cover` 為 `{image,alt}`，依序取案例封面、文章封面、內文第一張看得見的站內或 http(s) 圖片（略過隱藏與 1px 以下的圖），都沒有時為 `null`；取自帶手機版的內文圖時另有 `mobile`（`{src,width?,height?}`），搜尋與熱門、最新清單對應的欄位是 `coverImageMobile`。`GET /api/posts/[id]` 只有具 `posts:write` 者取得 `caseData`（完整內容）。案例頁關閉時，訪客讀取案例回 404。
- 匯出入以 `industry`（產業代稱）、`metrics`、`casePeriod`、`caseCoverImage`、`caseCoverImageAlt`、`brandName`、`brandPublic` 表示；匯出檔含未公開資料。匯入時產業代稱等於該篇目前的產業（含已刪除）就沿用；其他情況產業不存在或已刪除時該篇回報錯誤，不自動建立。
- 覆寫匯入不會把目前不公開的品牌名稱或指標改為公開：該項維持不公開，列在回應的 `notices`。新建案例照匯出檔保留公開狀態。`notices` 另列出沒有公開品牌名稱的已發布或排程案例，文字與批次發布的 `warning` 相同；草稿只在內容含未公開品牌名稱時列出（不阻擋）。
- `POST /api/posts/batch` 發布沒有公開品牌名稱的案例時，該筆結果帶 `warning`，提醒檢查並列出名稱出現的位置。
- 版本 `snapshot` 另含 `industry`、`metrics`、`casePeriod`、`caseCoverImage`、`caseCoverImageAlt`、`brandName`、`brandPublic`；較早的版本沒有，還原時保留目前值。例外：資料中的指標有自己的期間卻沒有 `casePeriod` 欄位時，還原與覆寫匯入都將 `casePeriod` 設為 `null`，沿用各自的期間。還原只能維持或收緊公開狀態：品牌名稱僅在目前也公開且名稱相同時公開，指標僅在目前有名稱、數值、實際顯示的期間與口徑都相同的公開指標時公開。還原回應的 `warnings` 列出內容含未公開品牌名稱等提醒。
- 匯入的代稱屬於某篇改名過的案例時，新建的內容以「目前全部不公開」處理，原案例不受影響。
- 目前指標有無法讀取的項目時，版本還原與覆寫匯入不寫入 `metrics` 與 `casePeriod`，並回提醒。
- 匯出、版本詳情與有 `posts:write` 權限的單篇讀取回應 `Cache-Control: private, no-store`。
- 已發布且沒有產業的案例，發布變更時須選產業；產業問題的 400 回應帶 `code: "CASE_INDUSTRY_REQUIRED"`。只有原本就是已發布案例可沿用已刪除的產業。
- 更新產業時省略 `enabled` 不改變啟用狀態。

### 案例產業 Industries

回應一律 `Cache-Control: private, no-store`；修改型方法需同源，成功後清除公開快取並寫入稽核紀錄。

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/admin/industries` | 全部產業（含已刪除）與各自的案例數 | `settings:manage` |
| POST | `/api/admin/industries` | 新增 `{name,slug,enabled}`；代稱重複（含已刪除）回 409 | `settings:manage` |
| PUT | `/api/admin/industries` | 依 `{ids}` 排序 | `settings:manage` |
| PUT | `/api/admin/industries/[id]` | 改名、改代稱、啟停 | `settings:manage` |
| DELETE | `/api/admin/industries/[id]` | 軟刪除，案例保留關聯 | `settings:manage` |
| PATCH | `/api/admin/industries/[id]` | `{restore:true}` 還原 | `settings:manage` |

---

## 分類 Categories

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/categories` | 取得分類列表 | Public |
| POST | `/api/categories` | 新增分類 | `categories:manage` |
| PUT | `/api/categories/[id]` | 更新分類 | `categories:manage` |
| PATCH | `/api/categories/[id]` | 復原、合併或撤銷合併，見下方說明 | `categories:manage` |
| DELETE | `/api/categories/[id]` | 刪除分類（可復原）；不存在回 404 | `categories:manage` |

分類與標籤的 `POST`、`PUT` 代稱重複（含垃圾桶中的項目）回 409；占用者在垃圾桶時訊息會指明。

---

## 標籤 Tags

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/tags` | 取得標籤列表 | Public |
| POST | `/api/tags` | 新增標籤 | `tags:manage` |
| PUT | `/api/tags/[id]` | 更新標籤 | `tags:manage` |
| PATCH | `/api/tags/[id]` | 復原、合併或撤銷合併，見下方說明 | `tags:manage` |
| DELETE | `/api/tags/[id]` | 刪除標籤（可復原）；不存在回 404 | `tags:manage` |

分類與標籤的 `PATCH` 依 body 決定動作：

| Body | 動作 | 回傳 |
|------|------|------|
| 無 | 復原已刪除的項目，不搬動文章 | 復原的項目 |
| `{ "mergeIntoId": "<id>" }` | 合併到另一個項目 | `movedPosts` |
| `{ "undoMerge": true }` | 撤銷合併並把文章搬回；合併後調整過的文章不動。需同源 | `movedPosts`、`skippedPosts` |

合併後來源已另行復原，或合併紀錄已超過保留筆數時，無法撤銷。目標已被刪除或再次合併，或較晚的合併動過相同文章時回 409，須先處理較晚的操作。篇數不含垃圾桶中的文章。

---

## 媒體 Uploads

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/uploads` | 取得上傳列表；`q` 比對檔名與替代文字，`missingAlt=true` 只列沒有替代文字的圖片，`deleted=true` 改列已刪除的檔案 | `uploads:write` |
| POST | `/api/uploads` | 上傳檔案，每次一個；只接受圖片、影片、音訊與 PDF，其他回 415；非 `multipart/form-data` 回 400。需同源 | `uploads:write` |
| GET | `/api/uploads/[id]` | 取得未刪除檔案的資料（含 `altText`、`caption`）與引用位置；`view=metadata` 只回檔案資料、不查引用。已刪除回 404 | `uploads:write` |
| PUT | `/api/uploads/[id]` | 更新 `altText`（120 字內）、`caption`（500 字內），只改有帶的欄位，空字串清空；已刪除回 404。需同源，留稽核 | `uploads:write` |
| PATCH | `/api/uploads/[id]` | 復原已刪除的檔案，原網址恢復；原檔遺失時回 409。需同源 | `uploads:write` |
| DELETE | `/api/uploads/[id]` | 刪除檔案（原檔保留，可復原）。需同源 | `uploads:write` |
| GET | `/api/files/[id]` | 取得檔案內容（僅限 `visibility=PUBLIC` 的檔案，否則 403）。常見圖片、影片、MP3 與 PDF 可直接開啟，其他類型以附件下載；PDF 以外的回應帶沙箱 CSP。JPEG、PNG、WebP 與 AVIF 可加 `?w=480`、`960` 或 `1600` 取得較小的 WebP，其他值回 400；原圖較窄、動畫或像素過多時回原圖 | Public |

---

## 使用者 Users

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/users` | 取得使用者列表 | `users:manage` |
| POST | `/api/users` | 新增使用者 | `users:manage` |
| PUT | `/api/users/[id]` | 更新使用者 | `users:manage` |
| PATCH | `/api/users/[id]` | 復原已停用的使用者，停用前的登入不會恢復；所屬角色已刪除時拒絕。需同源 | `users:manage` |
| DELETE | `/api/users/[id]` | 停用使用者（可復原） | `users:manage` |

---

## 角色 Roles

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/roles` | 取得角色列表 | `roles:manage` |
| POST | `/api/roles` | 新增角色；代稱重複（含已刪除的角色）回 409 | `roles:manage` |
| PUT | `/api/roles/[id]` | 更新角色；代稱重複同上 | `roles:manage` |
| PATCH | `/api/roles/[id]` | 復原已刪除的角色，權限與刪除前相同。需同源 | `roles:manage` |
| DELETE | `/api/roles/[id]` | 刪除角色（可復原） | `roles:manage` |

---

## 變更紀錄 Revisions

| 方法 | 端點 | 說明 |
|------|------|------|
| GET | `/api/revisions/[resource]/[resourceId]` | 列出變更紀錄的時間、操作者與類型（`UPDATE`、`RESTORE`、`MERGE`），不含內容 |
| GET | `/api/revisions/[resource]/[resourceId]/[revisionId]` | 列出還原後會改變的欄位，以及該筆紀錄與目前的內容 |
| POST | `/api/revisions/[resource]/[resourceId]/[revisionId]` | 還原成該筆紀錄，還原前的內容另存一筆。需同源。`homepage`、`about`、`services` 與 `collaboration` 只放進草稿：body `{draftRevision,replaceDraft?}`，`draftRevision` 是看到的草稿修訂號（沒有草稿時 0），不符回 412；已有草稿且未帶 `replaceDraft: true` 回 428 |

| `resource` | `resourceId` | 權限 |
|------|------|------|
| `homepage`、`about`、`services`、`collaboration` | `default` | `settings:manage` 或 `pages:draft` |
| `site-settings` | `default` | `settings:manage` |
| `category` | 分類 ID | `categories:manage` |
| `tag` | 標籤 ID | `tags:manage` |
| `industry` | 產業 ID | `settings:manage` |
| `role` | 角色 ID | `roles:manage` |
| `user` | 使用者 ID | `users:manage` |

- 兩個 GET 的回應一律 `Cache-Control: private, no-store`。沒有 `posts:write` 的人，比較結果中不可公開文章的標題以「未公開的文章」取代。
- 每個項目保留最近 50 筆。密碼與寄信設定不會保存，還原也不會改變它們。
- 還原會重新執行欄位驗證、媒體引用檢查與最後一位管理員保護。
- 稽核紀錄 `revision.restored`（使用者與角色為 `user.reverted`、`role.reverted`）記錄紀錄編號與改變的欄位；使用者另記前後角色，角色另記權限數量。
- 還原會改變訂閱區塊的開關、標題、說明或確認信提示時，另需 `subscribers:configure`。
- 項目已刪除、紀錄不存在或 `resource` 不支援時回 404；`MERGE` 紀錄須以 `undoMerge` 撤銷。

---

## 頁面草稿 Page Drafts

`page` 為 `homepage`、`about`、`services` 或 `collaboration`，其他值回 404。回應一律 `Cache-Control: private, no-store`，且不回傳草稿內容。修改型方法需同源。

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/page-drafts/[page]` | 草稿的修訂號、最後編輯者與時間；沒有草稿時為 `null` | `settings:manage` 或 `pages:draft` |
| PUT | `/api/page-drafts/[page]` | 儲存草稿；body `{content,revision,publicRevision?}`，`revision` 為目前看到的修訂號（沒有草稿時 0）。只檢查結構與長度，原始 HTML 會消毒 | `settings:manage` 或 `pages:draft` |
| DELETE | `/api/page-drafts/[page]` | 捨棄草稿（無法復原）；body `{revision}` | `settings:manage` 或 `pages:draft` |
| POST | `/api/page-drafts/[page]/publish` | 驗證並發布；body `{revision,confirm?}`。成功後清除公開快取並寫入稽核紀錄 | `settings:manage` |

- 412：草稿已被其他人修改、發布或捨棄；同時發布時後者也回 412。
- 404：沒有草稿時捨棄或發布（`revision` 為 0）。
- 428：草稿依據的公開版本已經過時。回應標頭 `X-Public-Revision` 是目前的公開版本號，確認後以 `confirm: <版本號>` 重送；期間公開內容又改變會再回 428。
- 409：引用的媒體已被刪除（`code` 為 `MEDIA_DELETED`）。
- 400：內容未通過發布驗證（例如「關於我」有人物圖片但沒有替代文字），或「關於我」、合作邀約的草稿依目前的清理規則會改變（修改任一內容重新儲存、預覽後再發布）。
- 429：`PUT` 各草稿端點有獨立的每 5 分鐘 300 次額度，一般端點仍是 100 次（讀取媒體檔案另計，見「錯誤碼」）。
- 首頁、版型與版面圖片只能經由草稿發布。首頁的 `content` 為 `{sections,navItems}` 加下列選填鍵；`navItems` 須包含全部導覽項目（含 `services`、`tools`），較早儲存的草稿在發布時自動補上。關於我的 `content` 與 `PUT /api/site-settings/about` 相同，該端點仍是儲存即公開。
- 首頁草稿另有四個選填鍵：`layout`（版型代號）、`arrangements`（`{版型:{blocks,palette,options}}`）、`sectionExtras`（`hero`、`about` 的 `focus`，`services`、`tools`、`cta` 的 `eyebrow`、`title`、`description`、`links`；`services` 另有 `serviceIds`，最多 5 個不重複的服務 ID，空陣列代表依服務頁順序取前 5 項上架服務；`tools` 另有 `toolIds`，最多 3 個不重複的工具 ID，空陣列代表最新上架的 3 個）、`placements`（`{位置:{image,alt,focus:{x,y}}}`，服務圖片的位置為 `service:<服務 ID>`）。有圖片時替代文字必填，焦點為 0–100、預設 50。版型開啟專業服務或工具箱區塊時，發布需要該區塊的標題；工具箱區塊預設不開啟。
- 缺少的鍵發布後沿用公開值。`arrangements`、`sectionExtras`、`placements` 再往下一層比照辦理：只需帶要改的版型、區塊或圖片位置，發布時在同一交易內併入當時的公開值；有帶的那一項整個取代（清空圖片送 `image: ""`，省略該位置代表不改）。發布驗證針對併入後的結果，問題出在沒帶到的公開內容時，訊息會註明。還原舊版本放進草稿時，該版本沒有、目前有的項目帶空值或預設值；沒有版型欄位的更舊版本沿用公開值。
- 合作邀約的 `content` 為 `{title,content,seoTitle,seoDescription,allowRawHtml,showRawHtmlToc,published}`，未帶的欄位視為空白，沒有必填欄位；`published` 決定發布後 `/collaboration` 是否啟用。
- 服務項目的 `content` 為 `{title,intro,concerns,services,caseId,steps,seoTitle,seoDescription,ogImage,published}`，全部是純文字。`concerns` 為 `{text,serviceId}`，`services` 為 `{id,name,summary,items,enabled}`，`steps` 為 `{title,description}`；服務的 `id` 不可重複。發布時，困擾指向不存在或已下架的服務、上架的服務缺少名稱、說明或內容，或公開頁面卻沒有上架的服務，都回 400。改選的 `caseId` 不是已公開的案例時也回 400（`code` 為 `FEATURED_CASE_UNAVAILABLE`）；沿用目前公開的案例不檢查。發布過的服務不能刪除：`content` 少了它時，發布後保留並標為下架。
- `POST /api/service-ids` 產生新服務的 `id`，回傳 `{id}`；需同源與 `settings:manage` 或 `pages:draft`，不寫入資料。
- 服務項目與合作邀約只能經由草稿發布，沒有直接讀寫公開內容的端點。
- 首頁的 `content` 另有選填的 `showBlogLink`、`showAbout`、`showCases`、`showSearchEntry`、`showFooterSocial`、`showFooterNewsletter`，發布時寫入站點設定的同名欄位；未帶時保留目前公開的值。
- 首頁的精選案例區塊（`key: "cases"`）以 `caseId` 指定一筆案例，空字串代表未指定；改選時只接受已公開且標題不含「【範例】」的案例，否則回 400。

---

## 網站設定 Site Settings

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/site-settings` | 取得網站設定；不含 `aboutTitle`、`aboutContent`、`aboutSeoTitle`、`aboutSeoDescription`、`aboutExcerpt`、`aboutPortrait`、`aboutPortraitAlt` | Public |
| PUT | `/api/site-settings` | 更新網站設定 | `settings:manage` |

`PUT` 只更新 body 帶入的欄位。後台各表單各自只送出有變更的欄位：站點設定與經典版專用文案。`showBlogLink`、`showAbout`、`showCases`、`showSearchEntry`、`showFooterSocial`、`showFooterNewsletter` 只能讀取，帶入時回 400；它們隨首頁草稿發布。欄位名稱與公開回應不因編輯位置搬移而改變；`communityTitle`、`communityDesc` 與統計欄位仍可由 API 讀寫，但前台沒有使用，後台不提供編輯。經典版文案的空字串與未設定相同，前台顯示預設內容。

`PUT /api/site-settings/about` 的 body 為 `{aboutTitle,aboutContent,aboutAllowRawHtml,aboutShowRawHtmlToc,aboutSeoTitle?,aboutSeoDescription?,aboutHideTitle?,aboutExcerpt?,aboutPortrait?,aboutPortraitAlt?}`。選填欄位未帶時保留目前值，空字串視為未填。SEO 標題上限 100 字、說明 300 字，含控制字元（含換行）回 400。摘要上限 300 字，可換行。人物圖片只接受站內圖片，須與替代文字（上限 120 字）一起帶入；有圖片但替代文字空白時可存草稿，發布或直接儲存回 400。

`showCases`（預設 `true`）控制實戰案例頁。關閉後 `/cases` 與案例內頁回應 404，`/portfolio` 不轉址，搜尋與網站地圖不含案例；開啟時 `/portfolio` 以不可快取的 301 轉到 `/cases` 並保留查詢參數。

---

## 分析 Analytics

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| POST | `/api/analytics/views` | 記錄瀏覽事件（僅計入已發布且非預覽來源的文章）。`referrer`（上一頁）與 `search`（網址參數）用於判斷來源，缺少時來源留空；上一頁去除查詢字串後才保存 | Public |
| GET | `/api/admin/analytics/articles/export` | 查詢參數 `days`、`q`、`type`、`category`、`issue`、`sort`、`order`；`Sec-Fetch-Site` 須為 `same-origin` 或 `none`，否則回 403。下載含 UTF-8 BOM 的 CSV（`Content-Type: text/csv; charset=utf-8`，`Cache-Control: private, no-store`）；讀不到 GA4 或 Search Console 時內容狀態照常匯出，無法讀取的成效欄位標示「無法讀取」，不顯示 0 | `analytics:view` |
| PUT | `/api/admin/analytics/advice-rules` | 調整建議規則（須送出全部欄位） | `settings:manage` |

---

## 活動紀錄（後台）

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| POST | `/api/admin/audit/export` | JSON body `{from?,to?,actor?,resource?,type?,level?}`，條件與活動紀錄頁相同（日期為台北時間 `YYYY-MM-DD`，`actor` 與 `resource` 各 100 字內；`type` 為內容類型代號，完全相符；`level` 為 `high`、`medium` 或 `low`；空字串視為未指定）。串流 CSV：時間、Actor、Action、Resource 類型、Resource ID、安全摘要、風險等級、操作者姓名、描述；只含 365 天內、匯出當下以前的紀錄。先寫入 `audit.exported`（日期、`type`、`level` 條件、筆數，以及 `filterActor`、`filterResource` 是否使用的布林值；不記 Actor 與 Resource 的文字），失敗時回 500 且不輸出；不認得的欄位或值回 400，非同源或 `Sec-Fetch-Site` 不是 `same-origin`／`none` 回 403 | `audit:view` 與 `exports:download` |

回應一律 `private, no-store`。沒有修改或刪除活動紀錄的端點。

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
| POST | `/api/newsletter/subscribe` | Email-only 申請；body `{email,captchaToken,retentionDays?,placement?}`；`placement` 只接受 `FOOTER`、`ARTICLE`、`HOME`（表單位置，其他值回 `400`，不影響寄信資格）。可選保存上限為 30–365 整數且只能縮短伺服器政策；缺省時另以舊表單的 180 天為上限。接受時固定 `202`，不揭露 Email 狀態；寄信關閉或設定缺漏時保存延後申請，零 token／provider 呼叫；完整設定且開啟時，申請與寄送工作在同一交易保存；由 maintenance 統一寄送 | Public（限流 + CAPTCHA） |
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
| GET | `/api/admin/subscribers` | 有界名單；query `q`、`page`、`pageSize`（上限 50）與三種 `status`（預設 `CONFIRMED`）。回傳 safe lifecycle DTO（識別碼、姓名、Email、狀態、同意版本、訂閱位置與時間；不含 CAPTCHA、來路、IP 或權杖）、三狀態 counts 與只按 `confirmedAt` 計算的 7/30 日成長；`Cache-Control: private, no-store` | `subscribers:view`（預設僅 ADMIN） |
| POST | `/api/admin/subscribers/export` | JSON body `{status?,q?}`（`status` 預設 `CONFIRMED`；搜尋字串可能是 Email，不放網址）；串流 CSV（台北時間），欄位為 Email、姓名、狀態、同意版本、訂閱位置、申請／確認／取消時間。先寫入只含狀態條件與筆數的稽核紀錄，失敗時回 500 且不輸出；不認得的欄位或 `status` 回 400，非同源或 `Sec-Fetch-Site` 不是 `same-origin`／`none` 回 403 | `subscribers:view` 與 `exports:download` |
| DELETE | `/api/admin/subscribers/[id]` | 永久刪除訂閱者個資；JSON body `{email,confirmedRequest?}`。需同源；Email 不符回 400，已取消者未確認回 400（`code: CONFIRMATION_REQUIRED`），找不到回 404，信件寄送中或鎖等待逾時回 409。稽核（操作者、訂閱識別碼、結果）與刪除同一交易寫入，寫入失敗回 500 且不刪除 | `subscribers:configure` |
| GET | `/api/admin/subscribers/settings` | 讀取 `newsletterTitle`、`newsletterDesc`、`newsletterConfirmHint`、`showNewsletter`、`newsletterEmailEnabled`、`newsletterRetentionDays` 與日／月／補寄日本地預算；禁止共用快取 | `subscribers:view` |
| PATCH | `/api/admin/subscribers/settings` | 嚴格 partial JSON，可更新訂閱區塊文案（標題 100、說明 500、確認信提示 200 字內，空字串清除）、兩個開關、30–365 天保存政策與正整數 `newsletterDailyLimit`／`newsletterMonthlyLimit`／`newsletterBackfillDailyLimit`；補寄日預算不得高於全站日預算；同源 Origin 與安全稽核 | `subscribers:configure`（預設僅 ADMIN） |

寄信開關預設 false。修改舊 `/api/site-settings` 的 `showNewsletter`、`newsletterTitle`、`newsletterDesc`、`newsletterConfirmHint` 另需 `subscribers:configure` 與同源檢查；舊 API 不接受 `newsletterEmailEnabled` 或 `newsletterRetentionDays`，避免權限旁路。欄位錯誤回 400、未登入 401、權限／來源不符 403、非預期失敗 500。
延後新申請保存伺服器輪次、來源、聲明版本、當時保存天數政策快照與絕對期限；同輪重送不延長期限，一般線上維持 30 天，legacy 於寄信就緒後才起算 30 天；confirmation 工作第一次可能被 provider 接受後另以 30 天為上限，與原期限取較早者。成功以實際接受時間為準；UNKNOWN 或 lease 到期以該 logical job 的最早 attempt 時間保守計算，且不代表已確認或已送達。切換開關、填 key 或重啟不自動補寄。

後台頁另顯示寄送工作 aggregate（待寄、處理中、provider 已接受、失敗、結果不明、略過／到期）與最近 worker 完成時間。暫時錯誤由 #63 依固定退避有限重試；結果不明或不符合安全條件的工作必須由管理員逐筆核對。

`status` 的合法值為 `PENDING | CONFIRMED | UNSUBSCRIBED`；非法或缺省值回到 `CONFIRMED`。

---

## 合作聯絡

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| POST | `/api/contact` | body `{submissionId,name,email,typeId,message,consent,captchaToken,details?}`；`submissionId` 由瀏覽器產生（16–64 字元英數與連字號），重送回成功且不新增。上限：稱呼 100、Email 254、內容 5000 字。`details` 見下方「依類型的選填欄位」 | Public（限流 + CAPTCHA） |
| GET | `/api/admin/inquiries` | query `status`（舊值 `CLOSED` 視為 `ARCHIVED`）、`type`、`deleted=1`、`page`；每頁 20 筆，只回傳遮蔽後的 Email，不含內容、選填欄位與備註 | `inquiries:manage` |
| GET | `/api/admin/inquiries/[id]` | 詳情，含完整 Email、內容、選填欄位 `details` 與內部備註 | `inquiries:manage` |
| PATCH | `/api/admin/inquiries/[id]` | `{status?,note?,updatedAt}`（只送有變動的欄位；狀態 `UNREAD`、`READ`、`REPLIED`、`DECLINED`、`ARCHIVED`）、`{markRead:true,updatedAt}`（限目前未讀，改為處理中），或 `{restore:true}`。`updatedAt` 取自詳情，版本不符回 409 | `inquiries:manage` |
| DELETE | `/api/admin/inquiries/[id]` | 軟刪除；封存的資料回 409 | `inquiries:manage` |
| POST | `/api/admin/inquiries/[id]/notify` | 重寄管理通知；通知未啟用回 400，60 秒內重複寄送回 429 | `inquiries:manage` |
| GET | `/api/admin/inquiries/export` | query `status`（舊值 `CLOSED` 視為 `ARCHIVED`）、`type`；串流 CSV（台北時間），六個選填欄位以中文名稱接在最後。先寫入稽核紀錄，失敗時回 500 且不輸出；`type` 格式不符回 400，`Sec-Fetch-Site` 不是 `same-origin`／`none` 回 403 | `inquiries:manage` 與 `exports:download` |
| PUT | `/api/admin/inquiries/settings` | partial：`showContact`、`contactTitle`、`contactDesc`、`showContactForm`、`contactSuccessMessage`、`inquiryNotifyEnabled`、`inquiryNotifyEmail` | `settings:manage` |
| GET/POST/PUT | `/api/admin/inquiry-types` | 清單（含已刪除）、新增 `{name,slug,hint,enabled,fieldGroup?}`、以 `{ids}` 重新排序 | `settings:manage` |
| PUT/DELETE/PATCH | `/api/admin/inquiry-types/[id]` | 更新（未送出 `fieldGroup` 時維持原值）、軟刪除、`{restore:true}` 還原；網址參數重複回 409 | `settings:manage` |

`/api/contact` 的狀態碼：`201` 已保存、`200` 重複送出、`400` 欄位有誤、`403` 人機驗證未通過、`409` 邀約類型已停用、表單欄位已變更或所選服務目前未提供、`413` 內容超過 64KB、`415` 不是 `application/json`、`429` 限流（含 `Retry-After`）、`500` 無法保存、`503` 表單未開放。所有回應為 `private, no-store`。`400` 與 `409` 的 `code` 是第一個有誤的欄位，例如 `typeId`、`service`、`budget`。

依類型的選填欄位（`details`）是「欄位代碼：字串」的物件，全部選填。新版表單即使未填也送出 `{}`，省略 `details` 時記錄舊版同意聲明。若其他欄位組的已知欄位去除前後空白後仍有值，回 409（`code` 為 `typeId`），請訪客重新確認，不收件。未知欄位忽略，選項不在清單時回 400。欄位與選項定義在 `web/src/modules/inquiries/domain/inquiry-fields.ts`。

| `fieldGroup` | 欄位 |
|---|---|
| `PROJECT` | `service`（已公開服務項目頁中上架服務的 `id`，或 `_unsure`）、`budget`（`undecided`、`under-30k`、`30k-100k`、`over-100k`） |
| `LECTURE` | `topic`（`ai-marketing`、`seo-ai-search`、`social`、`digital-ads`）、`schedule`（200 字內） |
| `EXPERIENCE` | `experienceType`（`food`、`daily-goods`、`space-event`、`other`）、`cooperation`（200 字內） |
| `NONE` | 無（新增類型時的預設值） |

保存時另存送出當時的服務名稱 `serviceName`；都沒填時 `details` 為 `null`。

合作聯絡與邀約類型的後台寫入另需同源 `Origin`，不符回 403。
管理通知信箱不出現在 `/api/site-settings`。到期（收件滿 180 天）的聯絡在所有後台端點視為不存在。

---

## 其他

| 方法 | 端點 | 說明 | 權限 |
|------|------|------|------|
| GET | `/api/search` | 全站搜尋 | Public |
| GET | `/api/nav` | 取得導覽列分類 | Public |
| GET/POST | `/api/cron/publish-scheduled` | 單一 maintenance orchestrator：排程文章、audit retention、逾期 pending、credential cleanup、到期合作聯絡清除與持久化寄信工作（`deliveryAccepted` 為 provider 接受數，非送達數）。需 `Authorization: Bearer <CRON_SECRET>`；回應只含 aggregate counts 與固定 failed job 代號；任一工作失敗回 500，其餘工作仍會執行 | Cron Secret |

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
| 412 | 草稿或未發布的變更已被其他人修改、發布或捨棄 |
| 428 | 公開內容已更新或會取代現有草稿，須確認後重送 |
| 429 | 請求過多（Rate Limit） |
| 500 | 伺服器錯誤 |

限流以來源與路由樣式計算，每 5 分鐘：

- 一般 API：100 次。
- `PUT /api/page-drafts/homepage`、`PUT /api/page-drafts/about`、`PUT /api/page-drafts/services`、`PUT /api/page-drafts/collaboration`、`PUT /api/posts/[id]/draft`、`PUT /api/tools/[id]/draft`：各自獨立的 300 次；文章與工具各自合計。
- `GET`、`HEAD /api/files/[id]`：所有檔案與寬度合計 1000 次，與上列分開計算。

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
