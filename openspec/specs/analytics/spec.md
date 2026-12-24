# analytics Specification

## Purpose
定義系統分析與追蹤功能的需求，包括 Google Analytics、GTM、Facebook Pixel 整合，以及文章瀏覽統計與儀表板報表功能。

## Requirements

### Requirement: Support Google Analytics 4
The system MUST include Google Analytics 4 script when a Measurement ID is provided via environment variables.

#### Scenario: GA ID provided
- **GIVEN** `NEXT_PUBLIC_GA_ID` is set to "G-12345"
- **WHEN** the application loads
- **THEN** the GA4 script with ID "G-12345" should be initialized

#### Scenario: GA ID missing
- **GIVEN** `NEXT_PUBLIC_GA_ID` is not set
- **WHEN** the application loads
- **THEN** the GA4 script should NOT be present

### Requirement: Support Google Tag Manager
The system MUST include Google Tag Manager script when a Container ID is provided via environment variables.

#### Scenario: GTM ID provided
- **GIVEN** `NEXT_PUBLIC_GTM_ID` is set to "GTM-ABCDE"
- **WHEN** the application loads
- **THEN** the GTM script with ID "GTM-ABCDE" should be initialized

### Requirement: Support Facebook Pixel
The system MUST include Facebook Pixel script when a Pixel ID is provided via environment variables.

#### Scenario: FB Pixel ID provided
- **GIVEN** `NEXT_PUBLIC_FB_PIXEL_ID` is set to "123456789"
- **WHEN** the application loads
- **THEN** the Facebook Pixel script with ID "123456789" should be initialized

### Requirement: View Trend Chart
The system SHALL display complete daily local view counts for the selected bounded period, including zero-view days and comparison with the immediately preceding equal-length period.

#### Scenario: 7-day trend
- **WHEN** an admin views the dashboard with a 7-day range
- **THEN** exactly seven Asia/Taipei calendar-day points SHALL be displayed
- **AND** missing-event days SHALL have a count of zero

#### Scenario: 30-day trend
- **WHEN** an admin selects a 30-day range
- **THEN** the chart SHALL update to exactly thirty daily points and a prior-period comparison

### Requirement: Top Posts Ranking
The system SHALL display a ranked list of popular posts.

#### Scenario: View top posts
- **WHEN** an admin views the dashboard
- **THEN** top 10 posts by view count SHALL be displayed

---

### Requirement: Device Distribution
The system SHALL display device type distribution.

#### Scenario: View device stats
- **WHEN** an admin views the dashboard
- **THEN** a pie chart of device types SHALL be displayed

### Requirement: Cover Image Cropping Before Upload
系統 SHALL 在後台封面上傳前提供裁切與縮放工具，並上傳裁切後的圖片以符合前台版面比例，同時保留使用者微調能力。

#### Scenario: Crop cover to recommended aspect ratio
- **WHEN** 使用者選擇封面圖片
- **THEN** 系統提供裁切 UI（固定比例/自由裁切、縮放）
- **AND** 上傳後封面在前台不跑版

### Requirement: Post View Analytics Collection
系統 SHALL 收集文章瀏覽事件並儲存必要的時間與裝置/來源資訊，以供儀表板與分析頁使用。

#### Scenario: Frontend records a post view
- **WHEN** 訪客瀏覽文章頁
- **THEN** 系統記錄一次 view event（依去重策略）

### Requirement: Post Analytics Reporting
The system SHALL report complete, database-aggregated post performance for the requested bounded period without truncating the source event set.

#### Scenario: Admin views top posts
- **GIVEN** valid view events exist in the requested period
- **WHEN** an admin opens post analytics
- **THEN** rankings, totals, and unique fingerprint counts SHALL include every matching non-deleted event
- **AND** no application-layer event cap SHALL alter the result

#### Scenario: Period exceeds five thousand events
- **GIVEN** more than 5,000 valid events exist in the requested period
- **WHEN** an admin requests article summaries
- **THEN** the totals SHALL remain complete and deterministic

#### Scenario: Duplicated filter query parameter does not crash the page
- **GIVEN** 請求 `/admin/analytics/posts?category=a&category=b`（同一參數出現多次，Next.js 提供陣列）
- **WHEN** 頁面解析篩選條件
- **THEN** 系統 SHALL 取用單一值（例如第一個）作為篩選條件
- **AND** 頁面 SHALL 正常渲染統計結果，MUST NOT 因參數為陣列而拋出 Prisma 驗證錯誤或渲染錯誤邊界

### Requirement: One-year Analytics Range Remains Queryable
The system SHALL support querying view events over up to one year without requiring pre-aggregated tables.

#### Scenario: 1-year range queries use indexed time filters
- **GIVEN** an admin selects a range up to one year
- **WHEN** the system counts or groups view events since a start date
- **THEN** the underlying storage SHALL provide an index supporting `deletedAt` + `viewedAt` filtering

### Requirement: Bounded Analytics Stats Range

The analytics stats endpoint SHALL validate and bound the requested date
range so that a client-supplied `days` parameter cannot request an
unbounded or invalid range.

#### Scenario: Days parameter within valid range is accepted
- **GIVEN** a request to `/api/analytics/stats` with a `days` query
  parameter within the supported range (e.g. 1 to 365)
- **WHEN** the system processes the request
- **THEN** it SHALL query `PostViewEvent` data for exactly that many days

#### Scenario: Out-of-range or invalid days parameter is rejected or clamped
- **GIVEN** a request to `/api/analytics/stats` with a `days` query
  parameter that is missing, non-numeric, zero, negative, or exceeds the
  supported maximum
- **WHEN** the system processes the request
- **THEN** it SHALL either reject the request with an error response or
  clamp the value to the nearest valid bound
- **AND** it SHALL NOT execute a query for an unbounded or negative date
  range

### Requirement: Local Traffic Source Classification
The system SHALL classify stored referers into deterministic local source groups without requiring GA4 or GTM reporting.

#### Scenario: Referer belongs to a known search engine
- **WHEN** a valid event referer matches a configured search-engine host
- **THEN** the event SHALL contribute to the Organic Search source group

#### Scenario: Referer is absent
- **WHEN** an event has no usable referer
- **THEN** the event SHALL contribute to Direct or Unknown according to one documented rule
