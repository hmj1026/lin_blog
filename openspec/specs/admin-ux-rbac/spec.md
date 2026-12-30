# admin-ux-rbac Specification

## Purpose
定義後台管理體驗與角色權限控管的需求，涵蓋編輯器 HTML 原始碼模式切換、側邊欄簡化與響應式版面、可設定的角色權限、文章預覽彈窗，以及前台管理連結、帳號資訊與載入狀態呈現。

## Requirements

### Requirement: Editor Can Toggle HTML Source Mode
後台文章表單 SHALL 清楚區分兩個層級：文章層級的互斥「視覺編輯器／原始 HTML」撰寫模式，以及只在
視覺編輯器內使用的進階 source view。進階 source view SHALL 使用不同於「原始 HTML 模式」的名稱與說明，
且 SHALL NOT 改變文章的 `allowRawHtml` 或消毒策略。文章層級模式 selector 的每個 hit target SHALL 至少 44px 高，並 SHALL 在可能丟失 HTML 結構或樣式的切換前顯示不可逆風險、取得確認並保留尚未儲存草稿。

#### Scenario: Toggle visual content source and back
- **GIVEN** 管理員的文章撰寫模式為「視覺編輯器」
- **WHEN** 管理員切換到「視覺內容原始碼」、修改內容再切回視覺畫面
- **THEN** 視覺畫面顯示的內容 SHALL 與原始碼一致
- **AND** 文章的 `allowRawHtml` SHALL 維持 `false`

#### Scenario: Select raw HTML authoring mode
- **WHEN** 管理員將文章撰寫模式切換為「原始 HTML」
- **THEN** 系統 SHALL 卸載 TipTap 並顯示純文字 HTML 編輯區
- **AND** 該控制 SHALL 與 TipTap 的進階 source view 有不同標籤與說明

#### Scenario: Mode controls expose accessible state
- **WHEN** 螢幕閱讀器或鍵盤使用者操作文章撰寫模式
- **THEN** 控制項 SHALL 暴露互斥選擇語意、目前選取狀態與可辨識名稱
- **AND** SHALL 支援標準鍵盤選擇操作

#### Scenario: Cancelling a lossy mode switch keeps the draft
- **GIVEN** 管理員已編輯尚未儲存內容
- **WHEN** 模式切換警告出現且管理員取消
- **THEN** 目前撰寫模式與草稿 SHALL 維持不變

### Requirement: Admin Sidebar Simplified
後台側欄 SHALL 分為「工作台」與「系統管理」，只顯示已完成且目前使用者有權存取的項目。所有已啟用的後台功能 SHALL 能從側欄或相關頁面到達。

#### Scenario: Sidebar has frontend link
- **WHEN** 管理者檢視側欄
- **THEN** 可由明確的連結開啟前台，且不會登出

#### Scenario: Authorized feature is discoverable
- **WHEN** 管理者有權匯入文章或檢視流量分析
- **THEN** 文章頁提供匯入／匯出入口，側欄、儀表板與文章頁提供流量分析入口

#### Scenario: 只有統計權限
- **GIVEN** 使用者可檢視統計，但沒有文章權限
- **WHEN** 開啟儀表板
- **THEN** 仍可進入流量分析

#### Scenario: Taxonomy tabs
- **WHEN** 管理者開啟「分類與標籤」
- **THEN** 可用頁籤切換有權限的頁面，原有網址仍可直接開啟

#### Scenario: Unauthorized feature is hidden
- **WHEN** 使用者缺少某個後台頁面所需的權限
- **THEN** 側欄、頁籤與相關頁面都不顯示該入口
- **AND** 直接開啟網址仍由伺服器拒絕

### Requirement: Configurable Role Permissions
系統 SHALL 提供可配置的角色權限矩陣，並用於控管 API 與後台頁面存取。

#### Scenario: Editor cannot manage tags
- **GIVEN** EDITOR 權限矩陣不含管理標籤
- **WHEN** EDITOR 嘗試呼叫標籤修改型 API
- **THEN** 系統拒絕

### Requirement: Post Preview Popup
後台文章編輯頁 SHALL 提供前台預覽 popup，且可預覽草稿內容。預覽 SHALL 使用文章最近成功儲存的
`allowRawHtml` 與 `showRawHtmlToc`，並套用與正式文章相同的隔離、寬版布局及目錄規則。表單存在未儲存變更時，系統 SHALL 提供「儲存並預覽」流程，只有儲存成功才開啟預覽；儲存失敗 SHALL 保留表單內容並顯示錯誤。

#### Scenario: Preview draft post
- **GIVEN** 文章狀態為 DRAFT
- **WHEN** 管理者點擊預覽
- **THEN** 新視窗顯示文章前台呈現結果

#### Scenario: Preview preserves raw HTML presentation settings
- **GIVEN** 草稿文章的 `allowRawHtml = true`
- **WHEN** 管理者開啟預覽
- **THEN** 預覽 SHALL 使用隔離 raw HTML iframe 與寬版內容布局
- **AND** 系統目錄可見性 SHALL 符合該文章的 `showRawHtmlToc`

#### Scenario: Dirty form saves before preview
- **GIVEN** 管理員修改撰寫模式、目錄偏好或內容但尚未儲存
- **WHEN** 管理員選擇預覽
- **THEN** 系統 SHALL 明確要求先儲存並提供「儲存並預覽」操作
- **AND** 只有儲存成功後才 SHALL 開啟使用最新資料的預覽

#### Scenario: Failed save does not open stale preview
- **GIVEN** 管理員的表單含未儲存變更
- **WHEN** 「儲存並預覽」失敗
- **THEN** 系統 SHALL 保留表單內容、顯示可恢復錯誤且 SHALL NOT 開啟舊資料預覽

### Requirement: Frontend Admin Link And Account Info
前台導覽 SHALL 僅在登入的管理者可見後台入口，並以一致的帳號控制區塊顯示帳號與角色資訊，且提供一致風格的登出確認流程。

#### Scenario: Logged out user does not see admin entry
- **WHEN** 使用者未登入
- **THEN** 前台不顯示後台入口與帳號資訊

#### Scenario: Logged in admin sees account control
- **WHEN** 管理者登入前台
- **THEN** 導覽列顯示一致的帳號區塊，包含帳號、角色與後台/登出入口

#### Scenario: Sign-out confirmation matches site UI
- **WHEN** 管理者點擊登出
- **THEN** 系統顯示符合站點設計語言的登出確認介面並於確認後完成登出

### Requirement: Admin Sidebar Responsive Layout
後台側邊欄與主版面 SHALL 在行動裝置寬度下維持可操作性：側邊欄於窄螢幕收合，並提供展開/收合的觸發入口；主內容區的留白間距 SHALL 隨螢幕寬度斷點調整，不得在手機寬度下固定佔用過大留白。

#### Scenario: Sidebar collapses on mobile width
- **WHEN** 管理者以手機寬度（375px 或更窄）檢視後台頁面
- **THEN** 固定寬度側邊欄不直接佔用版面，改為可透過觸發入口（如 hamburger 按鈕）展開的抽屜選單

#### Scenario: Sidebar remains visible on desktop
- **WHEN** 管理者以桌面寬度（md 斷點以上）檢視後台頁面
- **THEN** 側邊欄維持固定顯示，不需額外操作即可看到全部導覽項目

#### Scenario: Main content padding adapts to breakpoint
- **WHEN** 管理者以手機寬度檢視後台頁面
- **THEN** 主內容區 padding 縮小以保留更多可用內容寬度，桌面寬度則維持原有較大留白

### Requirement: Admin Loading State
後台 (admin) route group SHALL 提供有樣式的載入中畫面，取代瀏覽器/框架預設的無樣式載入畫面。

#### Scenario: Loading state shown while admin page data resolves
- **WHEN** 管理者導覽至任一後台頁面且該頁面資料尚未就緒
- **THEN** 系統顯示符合後台版面風格的載入中畫面，而非空白或無樣式畫面

### Requirement: Post Editing Information Hierarchy
後台文章新增與編輯頁 SHALL 將內容撰寫與文章設定分成可掃讀的資訊層級；桌面以主要內容欄搭配設定欄呈現，
行動版則依合理的閱讀與鍵盤順序堆疊為單欄。現有文章欄位與操作 SHALL 全數保留。版面 SHALL 沿用現有站點字型、色彩 token、
Button、Field、Card、邊框、圓角與 focus 樣式，不建立新的視覺語言。

#### Scenario: Desktop emphasizes authoring content
- **WHEN** 管理員以桌面寬度編輯文章
- **THEN** 標題、摘要、撰寫模式、媒體控制與內容編輯器 SHALL 位於主要內容欄
- **AND** 發佈、分類標籤、封面、精選、閱讀時間與 SEO SHALL 組織於設定欄

#### Scenario: Primary actions remain discoverable
- **WHEN** 管理員編輯長篇文章並捲動頁面
- **THEN** 返回、預覽、儲存、儲存中狀態與錯誤回饋 SHALL 集中於一致且可持續發現的 action area

#### Scenario: Mobile form becomes one operable column
- **WHEN** 管理員以手機寬度編輯文章
- **THEN** 主要內容與設定面板 SHALL 依 DOM 順序堆疊為單欄
- **AND** 不得產生頁面水平捲動或遮住主要操作

#### Scenario: Keyboard users can operate the complete form
- **WHEN** 管理員只使用鍵盤操作文章表單
- **THEN** 撰寫模式、媒體控制、所有欄位、預覽與儲存 SHALL 依可理解順序取得焦點
- **AND** 任何功能不得只依賴 hover 或拖曳

#### Scenario: Authoring mode targets meet touch size
- **WHEN** 管理員以觸控或鍵盤操作撰寫模式 selector
- **THEN** 每個互動 hit target SHALL 至少 44px 高
- **AND** SHALL 顯示現有設計系統的 focus 狀態

### Requirement: About Editor Page Is Permission Gated

系統 SHALL 以 `settings:manage` 或 `pages:draft` 權限守衛 `/admin/about` 編輯頁；兩者皆無者 SHALL 看到拒絕存取的說明。

#### Scenario: Unauthorized user cannot access about editor

- **GIVEN** 一位不具 `settings:manage` 與 `pages:draft` 權限的登入使用者
- **WHEN** 該使用者存取 `/admin/about`
- **THEN** 系統顯示拒絕存取的說明，不顯示編輯內容

#### Scenario: 只有草稿權限

- **GIVEN** 使用者只有 `pages:draft` 權限
- **WHEN** 開啟 `/admin/about`
- **THEN** 可以編輯與預覽草稿，但不能發布

### Requirement: Explicit Admin Access Denial
The system SHALL explain denied admin access without silently returning the user to an unrelated page.

#### Scenario: Authenticated user opens a restricted admin route
- **WHEN** an authenticated admin directly requests a route outside their permissions
- **THEN** the system SHALL render an access-denied state with a safe navigation action
- **AND** no protected data SHALL be rendered

### Requirement: Action-Oriented Admin Dashboard
The admin dashboard SHALL combine operational work summaries, content-performance context, and permission-aware shortcuts.

#### Scenario: Editor opens the dashboard
- **WHEN** an editor opens the dashboard
- **THEN** the page SHALL show relevant draft, scheduled, and recently updated content counts
- **AND** shortcuts SHALL only target operations the editor can perform

### Requirement: Site Settings Save Persists Cross-Tab Edits
後台站台設定表單以分頁（tabs）組織欄位時，單次「儲存」SHALL 持久化使用者在**所有分頁**所做的待存編輯，
而非僅送出當前作用中分頁的欄位。系統 MUST NOT 因使用者存檔時停留在某一分頁，而靜默丟棄其他分頁的編輯。

#### Scenario: Saving persists edits made across multiple tabs
- **GIVEN** 管理者於「一般」分頁修改站台名稱，並於「社群平台」分頁修改社群網址
- **WHEN** 管理者在其中任一分頁點擊「儲存」
- **THEN** 系統 SHALL 一併持久化兩個分頁的編輯（站台名稱與社群網址皆更新）
- **AND** MUST NOT 因當前停留分頁不同而丟棄其他分頁的變更

#### Scenario: No pending edits results in a no-op save
- **GIVEN** 管理者未做任何修改
- **WHEN** 點擊「儲存」
- **THEN** 系統 SHALL 不變更任何設定值（或送出等價於無變更的請求）

### Requirement: Dashboard Work Summary Reflects Poster Visibility
後台儀表板的「工作摘要」面板（草稿數、排程數、近期文章）SHALL 僅在使用者具備文章讀取權限
（`posts:write` 或等價的文章可視性）時呈現文章工作狀態。當使用者不具文章可視性時，系統 MUST NOT
以 `0` 假冒的計數呈現「0 篇草稿 / 0 篇排程」，以免對僅具分析權限者（`analytics:view`）誤示不存在的空狀態。

#### Scenario: Analytics-only user does not see fabricated post counts
- **GIVEN** 使用者具備 `analytics:view` 但不具 `posts:write`（無文章可視性）
- **WHEN** 開啟後台儀表板
- **THEN** 工作摘要面板 SHALL NOT 呈現以 `0` 假冒的草稿/排程計數
- **AND** 系統 SHALL 隱藏該面板或明示「無文章可視權限」，而非宣稱「0 篇草稿 / 0 篇排程」

#### Scenario: Poster sees real work summary counts
- **GIVEN** 使用者具備 `posts:write`
- **WHEN** 開啟後台儀表板
- **THEN** 工作摘要面板 SHALL 呈現真實的草稿數、排程數與近期文章

### Requirement: About Entry Shows Publication State
具有編輯權限的使用者 SHALL 能在側欄看到「關於我」，並得知頁面目前是否公開。

#### Scenario: 頁面未公開
- **GIVEN** `showAbout` 為 `false`
- **WHEN** 有權限的管理者檢視側欄
- **THEN** 顯示「關於我」並標示前台未啟用

### Requirement: Navigation Switches In Appearance
系統 SHALL 在「外觀與首頁」的導覽設定提供文章總覽、關於我與實戰案例的開關。
具有首頁草稿權限的人 SHALL 能在草稿中修改，並要求 `settings:manage` 權限才能發布生效。

#### Scenario: 關閉關於我
- **WHEN** 管理者關閉「關於我」並確認發布
- **THEN** 導覽不顯示該項目，`/about` 回應 404
- **AND** 發布前系統說明此開關會影響頁面是否公開

#### Scenario: 關閉實戰案例頁
- **WHEN** 管理者關閉「實戰案例」並確認發布
- **THEN** 導覽、sitemap 與搜尋不列出案例，`/cases` 與案例內頁回應 404

### Requirement: Single Editing Location
每個網站設定欄位 SHALL 只在一個後台畫面可以編輯。站點設定 SHALL 只管理全站共用資訊，並提供其他模組的入口。

#### Scenario: 編輯經典版主視覺
- **WHEN** 管理者要修改經典版的主視覺或首頁文案
- **THEN** 可在「外觀與首頁」的經典版專用區修改，站點設定不再提供相同欄位

#### Scenario: 搬移後前台不變
- **WHEN** 部署欄位搬移後的版本
- **THEN** 所有版型的前台內容與部署前相同

### Requirement: Homepage Health Notices
儀表板 SHALL 列出會讓共用首頁缺少內容的項目，並連到可處理的頁面。

#### Scenario: 首頁內容不足
- **WHEN** 編輯精選不足三篇、沒有已公開的生活文章、有已發布文章未分類，或沒有可公開的精選案例
- **THEN** 儀表板以文字列出各項原因、目前數量與處理入口

#### Scenario: 目前使用經典版
- **GIVEN** 啟用的版型不使用共用首頁設定
- **WHEN** 管理者開啟儀表板
- **THEN** 提醒標示為切換版型前的準備項目，不表示目前網站有問題

#### Scenario: 無法處理的項目
- **WHEN** 使用者沒有處理某個項目所需的權限
- **THEN** 儀表板不顯示該項目

### Requirement: Unread Inquiry Summary
儀表板 SHALL 向具有 `inquiries:manage` 權限的人顯示未讀合作聯絡數與最新未讀項目，且不顯示稱呼、Email 或內容。

#### Scenario: 進入未讀清單
- **WHEN** 管理者選擇未讀數
- **THEN** 系統開啟已套用未讀篩選的合作聯絡清單，筆數與儀表板一致

#### Scenario: 開啟單筆未讀聯絡
- **WHEN** 管理者以滑鼠或鍵盤選擇一筆最新未讀聯絡
- **THEN** 系統開啟該筆詳情

#### Scenario: 沒有權限
- **WHEN** 使用者沒有 `inquiries:manage` 權限
- **THEN** 儀表板不顯示未讀數、項目或入口

### Requirement: Contact Workspace Entry
後台側欄 SHALL 以「合作聯絡」作為單一入口，並由該處進入合作邀約頁面的編輯。

#### Scenario: 編輯合作邀約頁面
- **WHEN** 具有頁面編輯權限的管理者開啟「合作聯絡」
- **THEN** 可進入合作邀約頁面的編輯，原有網址仍有效

#### Scenario: 只有部分權限
- **WHEN** 使用者只能編輯頁面，或只能處理聯絡資料
- **THEN** 入口連到有權限的部分，不顯示其他部分
