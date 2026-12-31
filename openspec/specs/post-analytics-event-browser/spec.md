# post-analytics-event-browser Specification

## Purpose
定義文章分析事件瀏覽器功能的需求，包括逐筆瀏覽事件明細、敏感欄位依權限管控顯示，以及從聚合統計連結至個別事件詳情的導覽。

## Requirements

### Requirement: Post Analytics Event Browser
系統 SHALL 提供「文章統計事件明細」頁面，讓具備權限的管理者可檢視單筆瀏覽事件（包含 UA / IP）並進行篩選與分頁。

#### Scenario: View events for a post with filters
- **GIVEN** 管理者具有 `analytics:view_sensitive` 權限
- **WHEN** 管理者在事件明細頁設定 `deviceType=MOBILE`、`ipMode=equals` 並輸入 IP，且輸入 UA 關鍵字
- **THEN** 系統只顯示符合條件的事件，並支援分頁瀏覽

### Requirement: Sensitive Fields Are Permission-Gated
系統 SHALL 以權限控管事件明細頁與敏感欄位（UA / IP），僅允許具備 `analytics:view_sensitive` 的角色存取。

#### Scenario: Editor cannot access event browser
- **GIVEN** 使用者僅具有 `analytics:view` 權限
- **WHEN** 使用者嘗試進入事件明細頁
- **THEN** 系統拒絕存取並導回 admin 首頁（或等價處理）

### Requirement: Link From Aggregation To Event Details
系統 SHALL 在流量分析頁提供「訪客瀏覽明細」動作，導向對應文章的明細頁。

#### Scenario: Navigate from aggregation row to event list
- **GIVEN** 管理者正在流量分析頁，且具備 `analytics:view_sensitive`
- **WHEN** 點擊某篇文章的「訪客瀏覽明細」
- **THEN** 導向該文章的瀏覽明細，並沿用目前選擇的期間

### Requirement: Article Performance And Raw Event Separation
The system SHALL present aggregated article performance as the default single-post analytics experience and SHALL reserve raw event data for sessions with `analytics:view_sensitive`.

#### Scenario: Analytics viewer opens a post report
- **WHEN** a session has `analytics:view` but not `analytics:view_sensitive`
- **THEN** the session SHALL see aggregate performance and source information
- **AND** raw IP, user-agent, fingerprint, and event-level referer values SHALL NOT be rendered

#### Scenario: Sensitive viewer opens advanced audit
- **WHEN** a session with `analytics:view_sensitive` explicitly opens advanced event audit
- **THEN** bounded raw events and technical filters SHALL be available
- **AND** IP addresses SHALL be masked by default

### Requirement: Usable Event Date Filtering
The event audit SHALL accept accessible date/time controls, preserve valid filters in the URL, and visibly identify active filters.

#### Scenario: Admin applies a date range
- **WHEN** an authorized admin selects valid from and to values
- **THEN** the results SHALL be bounded to that range
- **AND** the active range SHALL be displayed without requiring ISO timestamp knowledge

### Requirement: IP Address Masking Correctness
系統於事件明細/稽核顯示遮罩後的 IP 位址時，SHALL 正確處理 IPv4 與 IPv6（包含 `::` 零壓縮）位址，
使遮罩後的輸出不得洩漏本應遮蔽的位址尾段（IPv6 的介面識別碼）。遮罩 MUST NOT 因 `::` 產生的空群組被
收合而選錯保留段，導致原應隱藏的資訊被顯示。

#### Scenario: Compressed IPv6 address masks without leaking the interface identifier
- **GIVEN** 一筆事件 IP 為壓縮 IPv6，如 `2001:db8::1`
- **WHEN** 系統於事件明細/稽核表格渲染遮罩後的 IP
- **THEN** 遮罩結果 SHALL 反映位址的高位網段並以佔位符隱藏尾段
- **AND** MUST NOT 輸出 `2001:db8:1:xxxx` 這類將尾段（介面識別碼）上移而洩漏的結果

#### Scenario: IPv4 address masking is preserved
- **GIVEN** 一筆事件 IP 為 IPv4，如 `203.0.113.7`
- **WHEN** 系統渲染遮罩後的 IP
- **THEN** 系統 SHALL 保留高位八位元組並遮蔽尾段（例如 `203.0.113.xxx`），行為與修正前一致

### Requirement: View Record Summary Comes First
訪客瀏覽明細 SHALL 先顯示所選期間的摘要，再顯示逐筆資料；兩者 SHALL 使用相同的篩選條件。

#### Scenario: 開啟明細
- **WHEN** 授權的管理者開啟某篇文章的瀏覽明細
- **THEN** 先看到瀏覽次數、不重複訪客、主要來源、裝置與每日趨勢
- **AND** 說明資料由本站記錄，可能與 GA4 不同

#### Scenario: 由摘要篩選
- **WHEN** 管理者點選某個來源、裝置或日期
- **THEN** 摘要與逐筆資料都只包含該條件，並可逐項取消

#### Scenario: 沒有來源的舊資料
- **WHEN** 期間內有來源欄位加入前的紀錄
- **THEN** 歸為「未記錄來源」，不併入直接造訪

#### Scenario: 技術資訊
- **WHEN** 管理者檢視逐筆資料
- **THEN** 預設顯示時間、來源與裝置，User-Agent 與遮蔽後的 IP 需展開才看得到
