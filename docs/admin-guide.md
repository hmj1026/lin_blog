# 後台指南

後台各頁面的功能、權限模型、操作守則、統計定義與活動紀錄規則。實際授權以伺服器端檢查為準；側邊欄隱藏入口只是操作提示，不是安全邊界。

## 目錄

1. [頁面與權限](#1-頁面與權限)
2. [各頁面功能](#2-各頁面功能)
3. [權限模型](#3-權限模型)
4. [文章統計定義](#4-文章統計定義)
5. [活動紀錄、隱私與保存](#5-活動紀錄隱私與保存)

## 1. 頁面與權限

每個頁面除表列權限外，也需要 `admin:access`。導覽定義在 `web/src/lib/admin-navigation.ts`。

| 分組 | 頁面 | 路徑 | 權限 |
|---|---|---|---|
| 總覽 | 儀表板 | `/admin` | `admin:access` |
| 內容管理 | 文章列表 | `/admin/posts` | `posts:write` |
| 內容管理 | 關於我 | `/admin/about` | `settings:manage` |
| 內容管理 | 合作邀約 | `/admin/collaboration` | `settings:manage` |
| 內容管理 | 匯入／匯出 | `/admin/import-export` | `posts:write` |
| 內容資源 | 分類管理 | `/admin/categories` | `categories:manage` |
| 內容資源 | 標籤管理 | `/admin/tags` | `tags:manage` |
| 內容資源 | 媒體庫 | `/admin/media` | `uploads:write` |
| 分析與受眾 | 文章統計 | `/admin/analytics/posts` | `analytics:view` |
| 分析與受眾 | 訂閱者名單 | `/admin/subscribers` | `subscribers:view` |
| 系統管理 | 使用者管理 | `/admin/users` | `users:manage` |
| 系統管理 | 角色權限 | `/admin/roles` | `roles:manage` |
| 系統管理 | 外觀與首頁 | `/admin/appearance` | `settings:manage` |
| 系統管理 | 站點設定 | `/admin/settings` | `settings:manage` |
| 系統管理 | 活動紀錄 | `/admin/audit` | `audit:view` |

## 2. 各頁面功能

### 儀表板

- 依登入者權限顯示草稿、排程、近期更新、文章成效與快捷操作；無權限的捷徑不會出現。
- 統計讀取失敗時使用頁面上的「重試」，不要以重新送出其他表單代替。
- 「成長」與「衰退」以同長前期比較；前期為 0 且本期有瀏覽時顯示為新流量。

### 文章列表與編輯器

- 支援伺服器端搜尋、狀態／分類／標籤／精選篩選與排序；條件與頁碼保留在 URL。當前頁沒有資料時自動改查最後一頁。
- 批次操作逐篇回報成功與失敗；變更篩選條件後，先前的選取會清除。
- 刪除的文章先進垃圾桶，可復原。永久性或覆蓋操作會先顯示影響範圍。
- 編輯器（Tiptap）只在內容變更時自動儲存，且不改變發布狀態。離開未儲存的頁面會出現警告。
- 出現版本衝突時，停止編輯並重新載入最新版本後再合併內容。
- 發布前確認欄位錯誤、SEO 預覽、閱讀時間、分類與標籤。

### 分類與標籤

- 支援搜尋、排序、軟刪除、復原與安全合併。合併前確認來源、目的與受影響文章數。
- 使用中的分類無法直接刪除，需先移除文章關聯或改用合併。
- 分類導覽只在分類管理維護，避免站點設定出現第二個寫入來源。

### 媒體庫

- 支援上傳、裁切、依類型與關鍵字查詢；條件以 URL 保存。
- 刪除前檢查封面、OG 圖、Hero 圖、文章 HTML 與 Raw HTML 的引用。使用中或解析結果不確定時一律阻擋。
- 「文章內文引用未檢查」警語只適用無法可靠解析的舊資料；先人工確認再處理，不要繞過阻擋。

### 訂閱者名單

- 可搜尋、分頁與複製單筆 Email。不提供批次複製、匯出與文章通知群發，以維持個資暴露邊界。
- 寄信服務設定需 `subscribers:configure`；寄測試信、核對與補寄訂閱確認信需 `subscribers:send`。操作步驟見 [電子報 Runbook](runbooks/newsletter-consent-lifecycle.md)。

### 使用者與角色

- 角色調整、停用與密碼重設是不同操作。
- 系統阻擋停用自己，以及停用或降級最後一位啟用中的管理者。
- 刪除角色前須先重新指派其使用者。角色頁可複製既有範本，並阻擋缺少相依權限的組合。

### 外觀與首頁、站點設定、關於我、合作邀約

- 站點設定依分區保存，只送出有變更的欄位；部分失敗時保留未儲存的輸入。
- 可先用桌面或手機預覽確認再儲存。
- 「前台已啟用／未啟用」只描述公開顯示狀態，不影響管理權限。

### 匯入與匯出

- 批次匯出與匯入文章。匯入時做格式與內容校驗，錯誤的資料會被阻擋並回報原因。

## 3. 權限模型

權限目錄與預設矩陣定義在 `web/prisma/permission-catalog.ts`；正式環境用的 `web/scripts/init-admin.js` 需同步維護。

| 權限 | 能力 | ADMIN | EDITOR |
|---|---|:---:|:---:|
| `admin:access` | 進入後台與儀表板 | ✓ | ✓ |
| `posts:write` | 文章與匯入／匯出 | ✓ | ✓ |
| `uploads:write` | 上傳與媒體庫 | ✓ | ✓ |
| `analytics:view` | 彙總文章統計 | ✓ | ✓ |
| `analytics:view_sensitive` | 原始瀏覽事件（遮罩 IP、UA） | ✓ | — |
| `categories:manage` | 分類管理 | ✓ | — |
| `tags:manage` | 標籤管理 | ✓ | — |
| `users:manage` | 使用者管理 | ✓ | — |
| `roles:manage` | 角色與權限管理 | ✓ | — |
| `settings:manage` | 站點設定、外觀、關於我、合作邀約 | ✓ | — |
| `subscribers:view` | 訂閱者名單與單筆 Email 複製 | ✓ | — |
| `subscribers:configure` | 寄信服務設定 | ✓ | — |
| `subscribers:send` | 測試信與訂閱確認信補寄 | ✓ | — |
| `audit:view` | 管理活動紀錄 | ✓ | — |

`READER` 角色預設沒有任何權限。

- 可在「角色權限」建立自訂角色。
- 除 `admin:access` 本身外，後台權限都必須搭配 `admin:access`；`analytics:view_sensitive` 另需 `analytics:view`。相依規則在 `web/src/modules/security-admin/domain/permission-dependencies.ts`。
- 權限變更後，受影響使用者的下一次請求就會刷新權限，不需重新登入。
- 保護分三層：`web/src/proxy.ts` 確認 `/admin/*` 已登入；後台版面檢查 `admin:access`；API 路由以 `requirePermission` 等檢查個別權限，拒絕時回 403。

## 4. 文章統計定義

- **日界線與範圍**：依 `Asia/Taipei` 日曆日切分，包含今天；`days` 限 1–90。沒有事件的日期補 0。
- **前期**：緊接本期之前、長度相同且不重疊的區間。
- **瀏覽數**：區間內符合條件的全部事件數。
- **每日平均**：本期瀏覽數除以所選日數，零事件日期計入分母。
- **變化率**：`(本期 - 前期) / 前期 × 100%`，四捨五入為整數。兩期皆 0 為 0%；前期 0、本期大於 0 標記為新流量。
- **篩選**：分類、標籤與發布日期同時套用於彙總、排行與前期比較。
- **來源占比**：該來源事件數除以總事件數。分類如下：
  - 站內：相對路徑或本站 host。
  - 自然搜尋：Google、Bing、Yahoo、DuckDuckGo、Baidu 等。
  - 社群：Facebook、Instagram、LinkedIn、X／Twitter、Threads、YouTube 等。
  - 外部推薦：可解析但不屬於前三類的 host。
  - 直接／未知：空值或無法解析的 referer。
- **敏感事件**：原始事件需 `analytics:view_sensitive`；IP 預設遮罩，完整識別資訊不可寫入活動紀錄。

## 5. 活動紀錄、隱私與保存

- 高風險操作成功後才寫入，內容含操作者、動作、資源類型與 ID、時間、白名單摘要。寫入紀錄失敗不會讓主要操作回報失敗，但伺服器會留下維運警告。
- 摘要只允許影響數量、變更欄位名稱、前後角色／狀態、範圍與引用識別等有界欄位；不得包含密碼、token、session、文章全文、完整 IP 或任意 request body。
- 保存 365 天，查詢以 365 天為最早邊界，每頁最多 100 筆，逾期資料由系統清理。
- 查閱需 `audit:view`；查閱權不代表可執行原操作。
