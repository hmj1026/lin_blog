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
The system SHALL record successful high-risk administrative actions with actor, action, resource identity, timestamp, and a non-sensitive summary.

#### Scenario: Administrator changes a user's role
- **WHEN** a user's assigned role is successfully changed
- **THEN** an audit event SHALL identify the actor, affected user, old role, new role, and timestamp
- **AND** the audit payload SHALL NOT contain passwords, tokens, full content bodies, or other secrets
