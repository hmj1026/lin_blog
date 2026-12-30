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
系統 SHALL 在圖片欄位上傳圖片前提供裁切、移動、縮放與即時預覽，並支援自由比例、原始比例與指定寬高；裁切時 SHALL 保留不公開的原圖供重新裁切；前台 SHALL 在圖框內完整顯示圖片，不再次裁切。GIF 與一次上傳多個檔案時不經裁切；媒體庫頁上傳單張圖片時可略過裁切。

#### Scenario: Crop cover with a chosen ratio
- **WHEN** 使用者選擇封面圖片
- **THEN** 裁切視窗預設為 1:1，並可改選原始比例、自由比例或其他固定比例
- **AND** 選自由比例時可拖曳四角與四邊調整範圍，圖片不變形

#### Scenario: Keep the whole image with original ratio
- **WHEN** 使用者選擇原始比例並直接套用
- **THEN** 儲存的圖片保留原圖完整構圖

#### Scenario: Crop to an exact size
- **WHEN** 使用者選自由比例並輸入寬 900、高 500
- **THEN** 儲存的圖片為 900×500 且不變形

#### Scenario: Crop again from the original
- **WHEN** 使用者對已裁切的圖片按「重新裁切」
- **THEN** 裁切視窗載入裁切前的原圖
- **AND** 結果存為新圖片，已使用舊圖片的其他位置不變

#### Scenario: Display the complete uploaded image in the frontend frame
- **WHEN** 前台圖框比例與上傳圖片比例不同
- **THEN** 前台完整顯示圖片並以底色補滿圖框
- **AND** 前台不對圖片再次裁切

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
- **GIVEN** 請求 `/admin/analytics?category=a&category=b`（同一參數出現多次，Next.js 提供陣列）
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
The system SHALL record the source of each article view from the referrer and query string supplied by the visitor's browser, without requiring GA4 or GTM reporting. The order SHALL be `utm_source`, then `fbclid` or `gclid`, then the external referrer, then direct.

#### Scenario: Visitor arrives from Facebook
- **WHEN** a visitor opens an article from a Facebook link
- **THEN** the event source SHALL be reported as Facebook

#### Scenario: Visitor enters the address directly
- **WHEN** a visitor opens an article without a referrer or campaign parameters
- **THEN** the event source SHALL be reported as direct

#### Scenario: Visitor navigates within the site
- **WHEN** a visitor opens another article through in-site navigation
- **THEN** the event source SHALL be reported as internal, not as the original external source

#### Scenario: Event predates source recording
- **WHEN** an event has no recorded source
- **THEN** it SHALL be reported as unrecorded and SHALL NOT be reported as internal or direct

### Requirement: Exclude Staff From Third-party Tracking
The system SHALL NOT load third-party tracking on public pages in a browser that has entered the admin area and has not logged out since.

#### Scenario: Staff member views the public site
- **GIVEN** a browser has opened an admin page
- **WHEN** it opens a public page
- **THEN** GA4, GTM and Meta Pixel SHALL NOT be loaded

#### Scenario: Staff member logs out
- **WHEN** the staff member logs out
- **THEN** public pages in that browser SHALL load the configured tracking again

### Requirement: Read GA4 and Search Console From the Server
The system SHALL read GA4 and Search Console reports only from the server with a read-only service account, cache successful results for about one hour, and SHALL NOT expose the credential or provider error text to the browser.

#### Scenario: Integration is not configured
- **WHEN** the credential, property or site setting is missing
- **THEN** the admin page SHALL show that the integration is not configured and list the missing settings
- **AND** the site and the rest of the admin SHALL keep working

#### Scenario: Only one integration is available
- **WHEN** GA4 is unavailable and Search Console is available, or the reverse
- **THEN** each SHALL report its own state and the available one SHALL still show its data

#### Scenario: Provider request fails
- **WHEN** Google rejects the request, times out or returns incomplete data
- **THEN** the admin page SHALL show an error with the reason and SHALL NOT show zero

### Requirement: Traffic Analysis Page
The system SHALL provide a traffic analysis page for users with `analytics:view`, filtered by a 7, 28 or 90 day period and by traffic channel, showing channels, session trend, article performance and devices from GA4.

#### Scenario: Totals agree
- **WHEN** an admin views any period, with or without a channel selected
- **THEN** the sessions of the selected channels, the trend, the devices, and the articles plus other pages SHALL add up to the same total

#### Scenario: Open a channel
- **WHEN** an admin selects a channel
- **THEN** its sources SHALL be listed and the trend, articles and devices SHALL only count that channel

#### Scenario: Renamed article
- **WHEN** readers entered through an address the article used before it was renamed
- **THEN** those sessions SHALL count toward the same article

#### Scenario: Open an article
- **WHEN** an admin selects an article
- **THEN** its reader sources, engagement rate, average engagement time, search terms and share links with UTM parameters SHALL be shown for all channels

#### Scenario: GA4 is unavailable
- **WHEN** GA4 is not configured or cannot be read
- **THEN** the page SHALL show the reason and SHALL still show the site's own view statistics
- **AND** the advanced audit SHALL remain limited to `analytics:view_sensitive`

### Requirement: Reader Action Events
The system SHALL send one GA4 event without parameters when a contact inquiry or a newsletter application is accepted, and SHALL NOT load tracking on the contact form page.

#### Scenario: Contact inquiry accepted
- **WHEN** a visitor's inquiry is accepted
- **THEN** the browser SHALL leave the form for a thank-you page without personal data, which sends the event once
- **AND** reloading or directly opening the thank-you page SHALL NOT send it again

#### Scenario: Newsletter application accepted
- **WHEN** a newsletter application is accepted
- **THEN** the event SHALL be sent once, or when the same tab next opens a tracked page if the form is on an untracked page; failed applications and management link requests SHALL NOT send it

#### Scenario: Excluded browser
- **WHEN** GA4 is not configured or the browser is marked as staff
- **THEN** no event SHALL be sent
