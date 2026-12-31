# admin-editor Specification

## Purpose
定義後台文章 WYSIWYG 編輯器的需求，包括輸出 HTML 內容、以相對路徑插入圖片，以及伺服器端對編輯內容進行 HTML 消毒的安全機制。

## Requirements

### Requirement: Admin WYSIWYG Editor Outputs HTML
系統 SHALL 在後台提供 WYSIWYG 編輯器，並以 HTML 字串輸出存入 `Post.content`。

#### Scenario: Admin saves HTML content
- **GIVEN** 管理員在後台編輯文章內容
- **WHEN** 送出儲存
- **THEN** API 收到並儲存 HTML 字串到 DB `Post.content`

### Requirement: Image Insert With Relative Paths
系統 SHALL 讓視覺編輯器與原始 HTML 文章撰寫模式共用既有圖片上傳能力。上傳成功後 SHALL 以相對路徑
表示圖片；視覺模式將圖片插入編輯器，原始 HTML 模式則 SHALL 提供替代文字、複製相對 URL、複製
`<img>` 片段與插入目前 textarea 游標位置的操作。

#### Scenario: Visual editor insert produces relative src
- **GIVEN** 管理員使用視覺編輯器
- **WHEN** 管理員上傳圖片並插入內容
- **THEN** 文章 HTML 內的 `<img src>` SHALL 使用 `/api/files/<id>` 形式的相對路徑
- **AND** 圖片 SHALL 插入目前的視覺內容

#### Scenario: Raw HTML insert produces accessible img fragment
- **GIVEN** 管理員使用原始 HTML 撰寫模式並在 textarea 中放置游標
- **WHEN** 管理員上傳圖片、輸入替代文字並選擇插入
- **THEN** 系統 SHALL 在目前 selection range 插入包含相對 `src` 與 escaped `alt` 的 `<img>` 片段
- **AND** 插入後 SHALL 恢復 textarea 焦點與可預期的游標位置

#### Scenario: Raw HTML author can copy relative URL
- **GIVEN** 圖片已成功上傳
- **WHEN** 原始 HTML 作者選擇複製圖片 URL
- **THEN** 剪貼簿內容 SHALL 為 `/api/files/<id>` 相對 URL

#### Scenario: Raw HTML author can copy img fragment
- **GIVEN** 圖片已成功上傳且作者已提供替代文字
- **WHEN** 原始 HTML 作者選擇複製 HTML
- **THEN** 剪貼簿內容 SHALL 為包含相對 URL 與 escaped 替代文字的 `<img>` 片段

#### Scenario: Upload failure does not mutate content
- **GIVEN** 管理員在任一文章撰寫模式上傳圖片
- **WHEN** 上傳、裁切或插入流程失敗
- **THEN** 系統 SHALL 顯示可辨識的錯誤訊息
- **AND** SHALL NOT 修改目前文章內容

### Requirement: Server-side HTML Sanitization
系統 SHALL 在寫入 DB 前對 HTML 做 sanitize，以降低 XSS 風險。當文章的 `allowRawHtml` 為 `true` 時，
系統 SHALL 改用寬鬆消毒規則（允許 `class`/`style`/`<style>` 等），但仍必須移除 `<script>`、`on*` 事件
屬性與危險 CSS 構造；當 `allowRawHtml` 為 `false`（預設）時，採嚴格消毒規則，
只保留視覺編輯器提供的格式，包含分隔線與段落、標題的靠左、置中、靠右；其他 `style` 一律移除。

#### Scenario: Dangerous HTML is sanitized on save
- **GIVEN** 內容包含 `<script>` 或事件屬性
- **WHEN** API 嘗試儲存內容
- **THEN** 危險內容被移除/清理後才寫入 DB

#### Scenario: Raw HTML mode preserves custom styling while still stripping scripts
- **GIVEN** 一篇 `allowRawHtml = true` 的文章，內容包含 `class`、`style` 屬性、`<style>` 標籤，以及
  `<script>` 或事件屬性
- **WHEN** API 嘗試儲存內容
- **THEN** `class`/`style`/`<style>` 被保留，但 `<script>` 與事件屬性仍被移除

### Requirement: About Page Reuses The Article Content Editor

系統 SHALL 讓 `/admin/about` 編輯頁重用既有文章內容編輯器，提供與文章一致的兩種模式：視覺（TipTap）與
原始 HTML 模式（`aboutAllowRawHtml`），並在原始 HTML 模式下提供自動目錄開關（`aboutShowRawHtmlToc`）。
共用的內容編輯區塊 SHALL 為單一實作（SSOT），由文章表單與「關於我」編輯頁共同使用，避免重複邏輯。

#### Scenario: Author about content in visual mode

- **GIVEN** 管理者位於 `/admin/about`，`aboutAllowRawHtml` 為 `false`
- **WHEN** 使用視覺編輯器輸入內容並儲存
- **THEN** 內容以 HTML 字串存入 `aboutContent`，並顯示於前台 `/about`

#### Scenario: Author about content in raw HTML mode

- **GIVEN** 管理者於 `/admin/about` 切換為原始 HTML 模式（`aboutAllowRawHtml = true`）
- **WHEN** 輸入含 `class`/`style`/`<style>` 的內容並儲存
- **THEN** 自訂樣式被保留並存入 `aboutContent`，前台以隔離 iframe 呈現

### Requirement: Server-side Sanitization Of About Content

系統 SHALL 在寫入 DB 前對 `aboutContent` 做 sanitize，規則依 `aboutAllowRawHtml` 決定：為 `false` 時採嚴格
消毒；為 `true` 時採寬鬆消毒（保留 `class`/`style`/`<style>`），但兩種模式皆 MUST 移除 `<script>`、`on*`
事件屬性與危險 CSS 構造。此行為 SHALL 重用文章內容既有的兩支 sanitizer。

#### Scenario: Dangerous about content is sanitized on save

- **GIVEN** 「關於我」內容包含 `<script>` 或事件屬性
- **WHEN** `PUT /api/site-settings/about` 嘗試儲存內容
- **THEN** 危險內容被移除/清理後才寫入 DB

#### Scenario: Raw about content preserves styling while stripping scripts

- **GIVEN** `aboutAllowRawHtml = true` 的內容含 `class`、`style`、`<style>`，以及 `<script>` 或事件屬性
- **WHEN** `PUT /api/site-settings/about` 嘗試儲存內容
- **THEN** `class`/`style`/`<style>` 被保留，但 `<script>` 與事件屬性仍被移除

### Requirement: Recoverable Admin Draft Editing
The article and About editors SHALL communicate unsaved state, automatically preserve eligible draft changes, and prevent accidental loss during navigation.

#### Scenario: Dirty draft is automatically saved
- **WHEN** an authenticated author pauses after changing a draft
- **THEN** the system SHALL debounce and save the dirty draft without changing its publication state
- **AND** the editor SHALL display the last successful save time

#### Scenario: Author leaves with unsaved changes
- **WHEN** an author attempts to leave while local changes are not safely persisted
- **THEN** the editor SHALL warn about potential loss and allow the author to remain

#### Scenario: Concurrent update conflicts
- **WHEN** automatic or manual save detects a stale optimistic-concurrency token
- **THEN** the editor SHALL stop overwriting and present a recoverable conflict state

### Requirement: Explicit Publication Workflow
The editor SHALL distinguish draft saving from publishing or scheduling and SHALL validate publication readiness before changing public state.

#### Scenario: Author publishes incomplete content
- **WHEN** an author requests publication with missing required content or invalid scheduling data
- **THEN** the system SHALL keep the current state unchanged
- **AND** focus SHALL move to a summary linked to field-level errors

#### Scenario: Author opens version history
- **WHEN** an editor has an existing post and permission to read versions
- **THEN** the editor SHALL expose a discoverable version-history entry using the existing post version capability

### Requirement: Script Removal Warning
The editor SHALL warn as soon as the content contains a `<script>` element, stating that it will be removed on save and that anything it renders will be blank.

#### Scenario: Paste HTML with a script
- **WHEN** an admin pastes HTML containing `<script>`
- **THEN** the warning SHALL appear before saving

### Requirement: Search And Sharing Card
The editor SHALL present the search title, search description, and sharing image as one card that is collapsed by default and SHALL show the values that will actually be used.

#### Scenario: No overrides
- **WHEN** all three fields are empty
- **THEN** the preview SHALL show the post title, excerpt, and cover image

#### Scenario: Override present
- **WHEN** a field has a custom value
- **THEN** the preview SHALL use it
- **AND** the collapsed card SHALL indicate that custom values exist

### Requirement: Shared Content Editor
文章、案例與固定頁面 SHALL 使用一致的編輯頁：主要區域為標題、摘要與內文，設定區只顯示該類型適用的欄位，並以相同方式顯示狀態、儲存、預覽、發布與衝突。

#### Scenario: 編輯不同類型
- **WHEN** 管理者依序開啟文章、案例、關於我與合作邀約
- **THEN** 主要操作位於相同位置並使用相同名稱
- **AND** 不適用的設定不顯示

#### Scenario: 固定頁面
- **WHEN** 管理者編輯固定頁面
- **THEN** 不提供刪除與修改網址

#### Scenario: 隱私權說明
- **WHEN** 管理者在固定頁面開啟隱私權說明
- **THEN** 可以檢視公開內容，並說明修改需由工程師處理

#### Scenario: 手機捲動
- **WHEN** 在手機捲動後台頁面
- **THEN** 選單按鈕隨頁面捲走，不遮住內容；回到頁面頂端可開啟選單

#### Scenario: 旋轉裝置
- **WHEN** 在平板或手機編輯時改變方向
- **THEN** 版面正確重排，已輸入的內容保留

### Requirement: About Summary And Portrait
關於我 SHALL 可填寫摘要與人物圖片，兩者皆可留空。

#### Scenario: 填寫後發布
- **WHEN** 管理者填寫摘要與人物圖片並發布
- **THEN** 前台在內文前顯示，圖片有替代文字

#### Scenario: 圖片沒有替代文字
- **WHEN** 有人物圖片但替代文字空白
- **THEN** 可以儲存草稿，但拒絕發布並指出需要補上的欄位

#### Scenario: 留空
- **WHEN** 兩個欄位都留空
- **THEN** 前台與升級前相同，沒有空白框
