# admin-crud Specification

## Purpose
定義後台管理介面的 CRUD 功能需求，包括分類、標籤、使用者與角色的管理、封面圖片上傳，以及僅限管理員存取的變更型 API 與表單、資料表的無障礙與版面呈現規範。

## Requirements

### Requirement: Admin Can Manage Categories
The system SHALL allow authorized admins to create, edit, order, soft-delete, and restore categories while showing navigation state, article usage count, and deletion impact.

#### Scenario: Admin updates nav categories
- **WHEN** an authorized admin changes category visibility or order
- **THEN** the frontend navigation SHALL reflect the saved order and visibility
- **AND** category navigation settings SHALL have one authoritative admin workflow

#### Scenario: Admin removes a category in use
- **WHEN** an admin initiates deletion of a category assigned to posts
- **THEN** the system SHALL show the affected post count and explain the relationship outcome before confirmation
- **AND** deleting the category SHALL NOT delete its posts

### Requirement: Admin Can Manage Tags
The system SHALL allow authorized admins to create, search, edit, soft-delete, restore, and safely consolidate tags while displaying post usage counts.

#### Scenario: Admin adds a new tag
- **WHEN** an authorized admin submits a valid unique tag name and slug
- **THEN** the tag SHALL be created and immediately available to post authoring

#### Scenario: Admin identifies unused tags
- **WHEN** an admin sorts or filters tags by usage
- **THEN** unused tags and their safe cleanup actions SHALL be identifiable

### Requirement: Admin Can Manage Users And Roles
The system SHALL provide searchable user and role management with explicit active state, impact-aware editing, and recovery-safe destructive actions.

#### Scenario: Admin creates a user with role
- **WHEN** an authorized admin submits a valid user identity, password, and active role
- **THEN** the user SHALL be created with that role and a clear success state

#### Scenario: Admin edits a user
- **WHEN** an admin opens a user for editing
- **THEN** role assignment, account status, and password reset SHALL be presented as distinct operations
- **AND** cancelling the editor SHALL not mutate the user

### Requirement: Site Settings Preserve Atomic User Intent
Site settings SHALL expose unsaved state, validate settings in context, save only intended changes, and avoid silent partial success across settings sections.

#### Scenario: One settings section fails to save
- **WHEN** a multi-resource settings operation cannot persist every intended change
- **THEN** the UI SHALL identify which section failed and which changes, if any, were committed
- **AND** it SHALL preserve the user's unsaved input for retry

#### Scenario: Admin previews site settings
- **WHEN** an admin requests a preview of pending homepage or brand settings
- **THEN** the system SHALL present the expected frontend result without publishing the pending changes

### Requirement: Cover Image Upload In Admin
系統 SHALL 支援在後台上傳文章封面圖片並儲存相對路徑到 `Post.coverImage`。

#### Scenario: Admin uploads cover and sees it on frontend
- **WHEN** 管理員上傳封面並發布文章
- **THEN** 前台文章列表/詳情顯示封面圖片

### Requirement: Admin-Only Mutation APIs
系統 SHALL 限制所有後台修改型 API（POST/PUT/PATCH/DELETE）只有具備後台存取權限與該操作所需權限的人可以呼叫。

#### Scenario: Non-admin cannot mutate resources
- **GIVEN** 使用者沒有後台存取權限，或缺少該操作所需的權限
- **WHEN** 呼叫任一後台修改型 API
- **THEN** 回傳未授權/禁止存取

### Requirement: Admin Form Input Label Association
後台管理表單（含站台設定表單）的每個輸入欄位 SHALL 與其說明文字建立可被輔助科技辨識的關聯：文字類 label SHALL 透過 `htmlFor`/`id` 配對或以 label 包裹輸入元素的方式關聯對應輸入；無獨立文字說明、僅以 placeholder 呈現用途的輸入欄位 SHALL 提供 `aria-label` 說明其用途。

#### Scenario: Text label associates with its input via htmlFor/id or wrapping
- **WHEN** 站台設定表單渲染一組帶有文字說明的輸入欄位
- **THEN** 該說明文字的 `label` 元素透過 `htmlFor` 對應輸入的 `id`，或直接包裹該輸入元素

#### Scenario: Placeholder-only input has an accessible name
- **WHEN** 站台設定表單渲染社群連結輸入（Facebook/Instagram/Threads/LINE 等僅以 placeholder 提示用途的欄位）
- **THEN** 該輸入元素具備 `aria-label`，讓螢幕閱讀器使用者可辨識欄位用途

### Requirement: Admin Data Table Horizontal Overflow
後台資料表格（列表頁使用的共用 table 元件）的容器 SHALL 在內容寬度超出可視區域時提供水平捲動，而非直接裁切內容。

#### Scenario: Table content scrolls on narrow viewport
- **WHEN** 管理者以窄螢幕（表格內容寬度超過可視寬度）檢視後台列表頁的資料表格
- **THEN** 表格容器可透過水平捲動查看被遮蔽的欄位，內容不會被直接裁切而無法讀取
