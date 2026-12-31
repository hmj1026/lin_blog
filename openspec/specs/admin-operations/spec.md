# admin-operations Specification

## Purpose
定義後台跨資源管理流程的共用操作契約，涵蓋一致且可存取的頁面狀態、不同輸入模式下的完整工作流程，以及高風險管理操作的稽核紀錄。

## Requirements

### Requirement: Consistent Admin Page States
The system SHALL provide shared, accessible loading, empty, success, error, retry, and destructive-confirmation states across admin pages.

#### Scenario: Recoverable admin request fails
- **WHEN** an admin data request fails without invalidating the session
- **THEN** the page SHALL display a contextual error and a keyboard-operable retry action
- **AND** the error SHALL be announced to assistive technology

#### Scenario: Destructive action requires confirmation
- **WHEN** an administrator initiates a destructive or broad-impact action
- **THEN** the system SHALL identify the target and expected impact before execution
- **AND** focus SHALL return to a predictable control after confirmation or cancellation

### Requirement: Admin Workflows Operate Across Input Modes
All primary admin workflows MUST remain operable with keyboard, touch, and viewports from 375 CSS pixels without relying on hover, color, or placeholder text alone.

#### Scenario: Touch user manages a media item
- **WHEN** a touch user opens the media library
- **THEN** copy, inspect, and delete actions SHALL be discoverable without hover

#### Scenario: Narrow viewport displays tabular data
- **WHEN** an admin table is rendered at 375 CSS pixels
- **THEN** all data and row actions SHALL remain reachable through a responsive card layout or an explicitly scrollable table region

### Requirement: High-Risk Admin Activity Is Auditable
The system SHALL record successful high-risk administrative actions with actor, action, resource identity, timestamp, and a non-sensitive summary. It SHALL also record publishing, unpublishing, and slug changes of posts and cases, successful logins, and repeated failed logins.

#### Scenario: Administrator changes a user's role
- **WHEN** a user's assigned role is successfully changed
- **THEN** an audit event SHALL identify the actor, affected user, old role, new role, and timestamp
- **AND** the audit payload SHALL NOT contain passwords, tokens, full content bodies, or other secrets

#### Scenario: 文章公開狀態或網址改變
- **WHEN** 文章或案例被發布、下架或改網址
- **THEN** 留下操作者、內容識別碼與改變的項目，不含內文

#### Scenario: 連續登入失敗
- **WHEN** 同一帳號在 15 分鐘內連續登入失敗 5 次
- **THEN** 留下一筆高風險紀錄，該段時間內不重複記錄
- **AND** 紀錄不含輸入的 Email、密碼與 IP

### Requirement: Readable Activity Log
活動紀錄 SHALL 以操作者姓名與白話描述呈現每筆操作，並標示高、中、低風險等級。等級 SHALL 由系統判定，管理者不能修改。

#### Scenario: 檢視紀錄
- **WHEN** 授權的管理者開啟活動紀錄
- **THEN** 每筆顯示時間、操作者、做了什麼、對象與風險等級，不需要看懂程式代號
- **AND** 對象仍存在且有權限時可以直接開啟

#### Scenario: 篩選高風險
- **WHEN** 管理者選擇高風險
- **THEN** 清單、總筆數、分頁與匯出都只包含高風險操作

#### Scenario: 升級前的紀錄
- **WHEN** 檢視功能上線前的紀錄
- **THEN** 同樣顯示描述與等級；無法辨識的動作顯示為中風險與原始代號

#### Scenario: 操作者摘要
- **WHEN** 管理者檢視某段期間
- **THEN** 顯示每位操作者的操作次數、高風險次數與最近操作時間，點選後套用該操作者

### Requirement: High-Risk Activity On Dashboard
儀表板 SHALL 向具有 `audit:view` 權限的人顯示近 7 天的高風險操作筆數。

#### Scenario: 從儀表板查看
- **WHEN** 管理者點選高風險筆數
- **THEN** 開啟已套用相同期間與等級的活動紀錄，筆數一致

#### Scenario: 沒有權限
- **WHEN** 使用者沒有 `audit:view` 權限
- **THEN** 儀表板不顯示筆數與入口
