# frontend Specification

## Purpose
定義前台進階功能與效能優化的需求，涵蓋目錄導覽、閱讀進度、社群分享、程式碼語法高亮、深色模式、SEO metadata、文章卡片版面與截斷、頁尾社群連結、頁面增量靜態再生（ISR）、打包優化、請求去重、串流渲染與 404 頁面樣式。

## Requirements

### Requirement: Table of Contents Navigation
The system SHALL provide one automatically generated inline table of contents in the main content column for normal blog posts with multiple headings, preserving anchor navigation and active-section highlighting without reserving the reader-discovery sidebar. For posts where `allowRawHtml = true`, the system-generated table of contents SHALL be explicitly opt-in through the per-post `showRawHtmlToc` flag and SHALL be hidden by default so author-provided HTML navigation is not duplicated. When enabled, the raw HTML TOC SHALL render in a standard `section-shell` immediately before the wide iframe and SHALL NOT reserve a fixed column beside it.

#### Scenario: Display TOC for a normal long article
- **GIVEN** a blog post has `allowRawHtml = false`
- **WHEN** the post contains multiple H2/H3 headings
- **THEN** the system SHALL display one inline TOC in the main content column listing those headings
- **AND** the desktop reader-discovery sidebar SHALL NOT contain a duplicate TOC

#### Scenario: Normal article TOC navigation
- **GIVEN** a normal article displays its TOC
- **WHEN** a user clicks on a TOC item
- **THEN** the page SHALL scroll to the corresponding heading

#### Scenario: Highlight active section for normal articles
- **GIVEN** a normal article displays its inline TOC
- **WHEN** a user scrolls through the article
- **THEN** the TOC SHALL highlight the currently visible section

#### Scenario: Raw HTML automatic TOC is disabled by default
- **GIVEN** a post has `allowRawHtml = true` and `showRawHtmlToc = false`
- **WHEN** the post contains multiple H2/H3 headings
- **THEN** the system SHALL NOT render its automatically generated TOC
- **AND** any author-provided TOC inside the raw HTML SHALL remain available

#### Scenario: Raw HTML automatic TOC is displayed when enabled
- **GIVEN** a post has `allowRawHtml = true`, `showRawHtmlToc = true`, and at least two H2/H3 headings
- **WHEN** a visitor opens the post
- **THEN** the system SHALL display the generated raw HTML TOC
- **AND** it SHALL appear in a standard `section-shell` immediately before the wide iframe without narrowing the iframe

#### Scenario: Raw HTML TOC navigation
- **GIVEN** a raw HTML post displays its system-generated TOC
- **WHEN** a user selects a TOC item
- **THEN** the parent page SHALL use the validated `postMessage` channel to position the iframe heading below the sticky site header

### Requirement: Reading Progress Indicator
The system SHALL display a reading progress indicator for blog posts.

#### Scenario: Progress bar visibility
- **WHEN** a user is reading a blog post
- **THEN** a progress bar SHALL appear at the top of the page

#### Scenario: Progress bar updates
- **WHEN** the user scrolls down the page
- **THEN** the progress bar SHALL reflect the percentage of content scrolled

---

### Requirement: Social Sharing Buttons
The system SHALL provide social sharing buttons on blog posts.

#### Scenario: Share to Facebook
- **WHEN** a user clicks the Facebook share button
- **THEN** the system SHALL open a Facebook share dialog with the post URL

#### Scenario: Share to Twitter
- **WHEN** a user clicks the Twitter share button
- **THEN** the system SHALL open a Twitter compose dialog with the post title and URL

#### Scenario: Share to LINE
- **WHEN** a user clicks the LINE share button
- **THEN** the system SHALL open LINE's share mechanism with the post URL

#### Scenario: Copy link
- **WHEN** a user clicks the copy link button
- **THEN** the post URL SHALL be copied to the clipboard with confirmation feedback

### Requirement: Code Syntax Highlighting
The system SHALL provide syntax highlighting for code blocks in blog posts.

#### Scenario: Display highlighted code
- **WHEN** a blog post contains a fenced code block with a language identifier
- **THEN** the code SHALL be rendered with syntax highlighting

#### Scenario: Copy code button
- **WHEN** a user hovers over a code block
- **THEN** a copy button SHALL appear

#### Scenario: Copy code
- **WHEN** a user clicks the copy button
- **THEN** the code content SHALL be copied to clipboard with feedback

---

### Requirement: Dark Mode
The system SHALL support dark mode for the frontend with readable contrast for text and interactive elements across primary pages and shared components.

#### Scenario: System preference detection
- **WHEN** a user visits with system dark mode enabled
- **THEN** the site SHALL automatically use dark theme

#### Scenario: Manual toggle
- **WHEN** a user clicks the theme toggle
- **THEN** the site SHALL switch between light and dark themes

#### Scenario: Preference persistence
- **WHEN** a user selects a theme preference
- **THEN** the preference SHALL be saved for future visits

#### Scenario: Readable contrast on dark surfaces
- **WHEN** the site is in dark mode
- **THEN** primary text, secondary text, and key UI surfaces SHALL maintain readable contrast on navigation, hero, and card components

### Requirement: Theme Toggle Integration
The system SHALL integrate the theme toggle into the navigation bar.

#### Scenario: Toggle visible in navbar
- **WHEN** a user views any page
- **THEN** a theme toggle button SHALL be visible in the navigation bar

#### Scenario: Theme toggle works
- **WHEN** a user clicks the theme toggle
- **THEN** the theme SHALL cycle through light/dark/system modes

---

### Requirement: SEO Metadata Integration
The system SHALL use custom SEO fields for page metadata when available.

#### Scenario: Use custom SEO title
- **WHEN** a post has seoTitle set
- **THEN** the page title SHALL use seoTitle instead of title

#### Scenario: Use custom SEO description
- **WHEN** a post has seoDescription set
- **THEN** the meta description SHALL use seoDescription instead of excerpt

#### Scenario: Use custom OG image
- **WHEN** a post has ogImage set
- **THEN** the Open Graph image SHALL use ogImage instead of coverImage

#### Scenario: Fallback to defaults
- **WHEN** SEO fields are empty
- **THEN** the system SHALL use title, excerpt, and coverImage as defaults

### Requirement: PostCard Responsive Layout
The system SHALL provide responsive PostCard layouts that adapt to different screen sizes and content types.

#### Scenario: Horizontal layout on desktop
- **WHEN** PostCard is displayed with horizontal layout on desktop (>768px)
- **THEN** the grid ratio SHALL be 0.8:1 (image:text) to prioritize text content

#### Scenario: Vertical layout on mobile
- **WHEN** PostCard is displayed on mobile (<768px)
- **THEN** the layout SHALL stack vertically with image on top

#### Scenario: Image aspect ratio for horizontal layout
- **WHEN** PostCard uses horizontal layout
- **THEN** the image container SHALL use aspect-square to accommodate social-style cover images

#### Scenario: Image aspect ratio for vertical layout
- **WHEN** PostCard uses vertical layout
- **THEN** the image container SHALL use aspect-4/3 for balanced visual weight

---

### Requirement: PostCard Content Truncation
The system SHALL truncate long content in PostCards to maintain consistent card heights.

#### Scenario: Excerpt truncation
- **WHEN** a post excerpt exceeds 2 lines
- **THEN** the excerpt SHALL be truncated with ellipsis (line-clamp-2)

#### Scenario: Tags limit
- **WHEN** a post has more than 3 tags
- **THEN** only the first 3 tags SHALL be displayed

---

### Requirement: PostCard Read More Indicator
The system SHALL provide visual feedback to indicate cards are clickable.

#### Scenario: Hover reveals read more
- **WHEN** a user hovers over a PostCard
- **THEN** a "繼續閱讀" label with arrow icon SHALL appear

#### Scenario: Card lift on hover
- **WHEN** a user hovers over a PostCard
- **THEN** the card SHALL lift slightly (translate-y) with enhanced shadow

---

### Requirement: Footer Social Links
The system SHALL display social media links in the footer when configured in site settings.

#### Scenario: Social links display
- **GIVEN** one or more social platforms are enabled in site settings (showFacebook, showInstagram, showThreads, showLine)
- **AND** the corresponding URL is provided
- **WHEN** the footer is rendered
- **THEN** the enabled social platform icons SHALL be displayed as clickable buttons

#### Scenario: No social links configured
- **GIVEN** no social platforms are enabled or no URLs are provided
- **WHEN** the footer is rendered
- **THEN** the social links section SHALL NOT be displayed

#### Scenario: Social link hover effect
- **WHEN** a user hovers over a social link button
- **THEN** the button SHALL transition to filled brand color with white icon

### Requirement: Public Page Incremental Static Regeneration

Public-facing content pages SHALL use Incremental Static Regeneration
(ISR) instead of fully dynamic rendering, so that repeat requests within
the revalidation window are served from cache instead of re-querying the
database on every request.

#### Scenario: Home, post detail, category and tag pages are cached
- **GIVEN** a visitor requests the home page, a post detail page, a
  category page, or a tag page
- **WHEN** the page has already been rendered within its revalidation
  window
- **THEN** the system SHALL serve the cached render instead of
  re-executing the page's data-fetching logic against the database
- **AND** the cached HTML SHALL NOT contain any signed-in user's identity
  or admin links

#### Scenario: Blog list remains dynamic
- **GIVEN** the blog list page reads its pagination and filters from the
  query string
- **WHEN** a visitor requests it
- **THEN** the system SHALL render it dynamically per request

#### Scenario: Content changes invalidate cached pages immediately
- **GIVEN** public pages are cached
- **WHEN** an authorized mutation or the scheduled publish job changes
  public content
- **THEN** the next request to any cached public page SHALL reflect the
  change
- **AND** saving a draft that stays a draft SHALL NOT invalidate the cache

#### Scenario: Content becomes visible again after the revalidation window
- **GIVEN** a cached public page has passed its revalidation window
- **WHEN** a new request arrives
- **THEN** the system SHALL regenerate the page in the background (or on
  next request) and SHALL reflect content changes made since the last
  render within a bounded, documented time window: about 60 seconds for
  pages receiving traffic and at most 300 seconds for idle pages
  (`revalidate = 60`, `expireTime = 300`), plus up to 5 minutes of
  browser-side router caching during in-site navigation

#### Scenario: Failed reads are not cached
- **GIVEN** the database is unavailable while a cached page is generated
- **WHEN** the page's primary content cannot be read
- **THEN** the system SHALL fail the generation instead of caching
  fallback content
- **AND** reader-discovery lists and the newsletter form MAY keep their
  isolated degraded states for at most one revalidation window

#### Scenario: Draft preview does not block caching of published content
- **GIVEN** the post detail page supports session-based draft preview
- **WHEN** a request does not carry an active draft-preview context (e.g.
  no draft mode / preview cookie)
- **THEN** the system SHALL NOT perform a session lookup that would force
  the page out of the cached/ISR rendering path
- **AND** a request that does carry an active draft-preview context SHALL
  still be able to view the current draft content

#### Scenario: Search remains fully dynamic
- **GIVEN** the search page renders results based on a query string
- **WHEN** a visitor performs a search
- **THEN** the system SHALL continue to render this page dynamically per
  request, as its output is inherently query-dependent and not
  cacheable via ISR

### Requirement: Bundle Optimization

The frontend application SHALL optimize bundle size through proper import patterns.

#### Scenario: Lucide React Icons Import Optimization
- **WHEN** components import icons from lucide-react
- **THEN** Next.js optimizePackageImports SHALL automatically transform barrel imports to direct imports
- **AND** development server boot time SHALL be reduced

#### Scenario: Third-Party Library Lazy Loading
- **WHEN** the application loads analytics providers (GA, GTM, Facebook Pixel)
- **THEN** these scripts SHALL be loaded after hydration using dynamic imports with `ssr: false`
- **AND** the initial bundle size SHALL not include these libraries

---

### Requirement: Request Deduplication

The application SHALL use React.cache() to deduplicate data fetching within a single request.

#### Scenario: Session Data Deduplication
- **WHEN** multiple components call getSession() within a single request
- **THEN** the session SHALL only be fetched once from the database
- **AND** subsequent calls SHALL return the cached result

#### Scenario: Site Settings Deduplication
- **WHEN** multiple components call siteSettingsUseCases.getDefault() within a single request
- **THEN** the settings SHALL only be queried once
- **AND** subsequent calls SHALL return the cached result

---

### Requirement: Streaming Rendering

The application SHALL use Suspense boundaries strategically to enable streaming rendering where appropriate.

#### Scenario: Page Layout with Data Loading
- **WHEN** a page has data-dependent sections
- **THEN** static layout elements SHALL render immediately
- **AND** data-dependent sections SHALL stream in with loading states

#### Scenario: Heavy Components Lazy Loading
- **WHEN** heavy components (e.g., TiptapEditor) are used in admin pages
- **THEN** these components SHALL be dynamically imported
- **AND** a loading skeleton SHALL be displayed during load

### Requirement: Site-Wide Styled Not-Found State
系統 SHALL 提供統一且符合站點視覺風格的找不到頁面（404），取代框架預設的無樣式畫面。前台動態路由（文章/分類/標籤）觸發的 `notFound()` SHALL 回傳 HTTP `404` 狀態碼，不得因套用會觸發串流（streaming）的 route-group／根層 `loading.tsx` 而使狀態碼降級為 `200`。

> 實作註記：Next.js 15 App Router 中，任一祖先層級的 `loading.tsx` 會為其下動態路由建立 Suspense streaming 邊界，於送出 loading shell 時即提交 HTTP `200`，使其後的 `notFound()` 無法再改寫狀態碼。因此前台不提供 route-group／根層載入骨架（前台頁面以 ISR 快取、載入骨架效益低），以維持草稿/不存在內容之 `404` 契約（見 `update-frontend-ui-cohesion`／`fix-perf-caching` 之草稿不外洩不變式）。載入骨架僅於後台提供（見 `admin-ux-rbac` 之 Admin Loading State）。

#### Scenario: Styled not-found page for missing content
- **WHEN** 使用者造訪不存在的文章、分類或標籤頁面（觸發 `notFound()`）
- **THEN** 系統顯示符合站點視覺風格的 404 頁面，而非框架預設的無樣式畫面

#### Scenario: notFound() on frontend dynamic routes preserves 404 status
- **WHEN** 匿名使用者直接請求不存在或未授權（草稿）的文章/分類/標籤路由，觸發 `notFound()`
- **THEN** HTTP 回應狀態碼為 `404`（而非因載入骨架串流而降級為 `200`），且已發布內容仍正常回傳 `200`

### Requirement: Sitemap Coverage
`/sitemap.xml` 的內容 SHALL 反映請求當下資料庫中已發佈、未刪除且已到發佈時間文章的 URL
（含 `lastModified`），連同基本頁面（首頁、文章列表）與已發布的獨立頁面（關於我、聯絡我、合作邀約、實戰案例列表）。
實戰案例使用 `/cases/<slug>`。本 change SHALL 使用明確的
`force-dynamic` metadata route；若未來改用 revalidation,必須另行明文記錄有界 window。sitemap
內容 SHALL NOT 於 build 時固化；資料庫不可用時 SHALL 回退為僅含基本頁面的清單並記錄安全的
structured error event，不得輸出 raw error、DSN、stack、secret 或文章內容，也不得使回應失敗
（5xx）或使 build 失敗。production response SHALL 使用已驗證的 canonical site URL,不得使用
`https://example.com` placeholder。

#### Scenario: Published posts are listed
- **GIVEN** 資料庫中存在已發佈且未刪除的文章
- **WHEN** 請求 `/sitemap.xml`
- **THEN** 回應收錄每篇已發佈文章的 `/blog/<slug>` URL 與 `lastModified`，以及首頁與 `/blog`

#### Scenario: Database outage falls back without failing
- **GIVEN** 資料庫暫時不可用
- **WHEN** 請求 `/sitemap.xml`
- **THEN** 回應仍成功（HTTP 200）並至少含首頁與 `/blog`，且以穩定事件碼記錄錯誤而非靜默吞掉；log 不含 raw error、DSN、stack、secret 或文章內容

#### Scenario: Build does not bake sitemap content
- **GIVEN** 於無資料庫連線的環境執行 production build
- **WHEN** build 完成後啟動 runtime,再於 build 後新增並發佈一篇文章並請求 `/sitemap.xml`
- **THEN** 回應反映請求當下資料庫中的已發佈文章（含新文章 slug 與 `lastModified`），而非 build 時固化的清單

#### Scenario: Visibility rules exclude non-public posts
- **GIVEN** 資料庫中同時存在 draft、已刪除、尚未到 `publishTime` 與已發佈文章
- **WHEN** 請求 `/sitemap.xml`
- **THEN** 只收錄已發佈、未刪除且已到發佈時間的文章 URL
- **AND** 未發布的獨立頁面不收錄

#### Scenario: Production sitemap uses the configured canonical host
- **GIVEN** production runtime 的 `NEXT_PUBLIC_SITE_URL` 已設定為正式 canonical URL
- **WHEN** 請求 `/sitemap.xml`
- **THEN** 所有 URL 使用該 canonical host,且不出現 `https://example.com` 或其他 placeholder host

> Scope note:本 change 不新增分類/標籤頁,也不處理 sitemap index/splitting；接近 sitemap protocol URL/大小上限時需另案處理。

### Requirement: Conditional About Link In Public Navigation

系統 SHALL 由後台設定 `showAbout` 決定前台導覽列是否顯示「關於我」連結；當 `showAbout` 為 `true` 時，
導覽列 SHALL 顯示指向 `/about` 的「關於我」連結，比照既有 `showBlogLink` 的條件顯示行為；為 `false` 時
MUST NOT 顯示。

#### Scenario: About link shown when enabled

- **GIVEN** `showAbout` 為 `true`
- **WHEN** 使用者檢視前台導覽列
- **THEN** 導覽列顯示「關於我」連結，指向 `/about`

#### Scenario: About link hidden when disabled

- **GIVEN** `showAbout` 為 `false`
- **WHEN** 使用者檢視前台導覽列
- **THEN** 導覽列不顯示「關於我」連結

### Requirement: Public About Page Rendering And Visibility

系統 SHALL 提供公開 `/about` 頁面，依 `aboutAllowRawHtml` 以視覺內容（含目錄）或原始 HTML 隔離 iframe 呈現
`aboutTitle` 與 `aboutContent`；當 `showAbout` 為 `false` 時，`/about` SHALL 回應 not-found（404），不得讓
隱藏頁面經由直接 URL 被存取。頁面 SHALL 為 DB 後端動態頁（不於建置期連線資料庫）。

#### Scenario: About page renders when enabled

- **GIVEN** `showAbout` 為 `true` 且已設定 `aboutTitle`/`aboutContent`
- **WHEN** 使用者造訪 `/about`
- **THEN** 頁面顯示標題與內容；原始 HTML 模式時內容於隔離 iframe 中呈現

#### Scenario: About page returns not-found when disabled

- **GIVEN** `showAbout` 為 `false`
- **WHEN** 使用者直接造訪 `/about`
- **THEN** 系統回應 404（styled not-found），不顯示任何「關於我」內容

#### Scenario: 自訂 SEO

- **GIVEN** 管理者已發布關於我的 SEO 標題與說明
- **WHEN** 搜尋引擎或社群平台讀取 `/about`
- **THEN** 頁面提供該標題與說明；留空時分別使用頁面標題與站點說明

#### Scenario: 隱藏頁面標題區

- **GIVEN** 管理者已開啟「隱藏頁面標題區」並發布
- **WHEN** 訪客開啟 `/about`
- **THEN** 畫面不顯示系統標題區，內容從版型本身開始
- **AND** 頁面仍有一個供搜尋引擎與輔助科技讀取的主標題

#### Scenario: 既有頁面不受影響

- **GIVEN** 管理者尚未設定新欄位
- **WHEN** 部署新版本
- **THEN** 關於我的標題區與內容和部署前相同

#### Scenario: 頁面未啟用

- **GIVEN** `showAbout` 為 `false`
- **WHEN** 讀取 `/about` 或公開 API
- **THEN** 回應不含關於我的標題、內容與 SEO 欄位

### Requirement: Case Studies
系統 SHALL 以文章的「類型」欄位區分文章與實戰案例，預設為文章。案例沿用文章的編輯、媒體、版本、SEO 與排程
功能，公開網址為 `/cases` 與 `/cases/<slug>`。後台「外觀與首頁」的導覽項目 SHALL 提供案例頁的公開開關，隨首頁草稿發布，預設開啟。

#### Scenario: 案例不混入文章
- **GIVEN** 一篇已發布的案例與文章屬於相同的分類與標籤
- **WHEN** 顯示文章總覽、分類頁、標籤頁、首頁文章區塊、相關文章、最新文章、熱門文章或 RSS
- **THEN** 只出現文章

#### Scenario: 同一內容只有一個網址
- **WHEN** 訪客以 `/blog/<slug>` 開啟已發布的案例，或以 `/cases/<slug>` 開啟已發布的文章
- **THEN** 系統轉到該類型的網址
- **AND** 未發布的內容在兩個網址都回應 404

#### Scenario: 搜尋包含案例
- **WHEN** 站內搜尋的結果含有案例
- **THEN** 結果標示為實戰案例，並連到案例網址

#### Scenario: 尚無案例
- **GIVEN** 沒有任何已發布的案例
- **WHEN** 訪客開啟 `/cases`
- **THEN** 頁面說明案例整理中，並要求搜尋引擎不要收錄
- **AND** 導覽與 sitemap 不列出 `/cases`

#### Scenario: 關閉案例頁
- **GIVEN** 管理者已關閉案例頁
- **WHEN** 訪客開啟 `/cases`、任一案例網址，或瀏覽導覽、搜尋與 sitemap
- **THEN** 案例網址回應 404，其餘位置不出現案例
- **AND** 後台的案例資料保持不變，重新開啟後恢復顯示

#### Scenario: 舊作品集網址
- **WHEN** 訪客開啟 `/portfolio`
- **THEN** 案例頁開啟時，系統以單次 301 轉到 `/cases`，且瀏覽器不長期記住
- **AND** 案例頁關閉時回應 404

#### Scenario: 匯出再匯入
- **WHEN** 管理者匯出文章與案例後再匯入
- **THEN** 類型保持不變；沒有類型的舊匯出檔視為文章，覆寫既有內容時保留原類型

### Requirement: Collaboration Page
系統 SHALL 提供後台可編輯的 `/collaboration` 頁，內容呈現方式與「關於我」相同，並支援 SEO 標題與說明。

#### Scenario: 發布後可開啟
- **GIVEN** 管理者已發布合作邀約
- **WHEN** 訪客開啟 `/collaboration`
- **THEN** 頁面顯示標題與內容

#### Scenario: 未發布的內容不外洩
- **GIVEN** 合作邀約未發布
- **WHEN** 訪客開啟 `/collaboration` 或任何公開 API
- **THEN** 標題、內容與 SEO 欄位不出現在回應中

#### Scenario: 未發布時導向合作聯絡
- **GIVEN** 合作邀約未發布，且 `/contact` 已開啟
- **WHEN** 訪客開啟 `/collaboration`
- **THEN** 系統以單次 301 轉到 `/contact`，且瀏覽器不長期記住此轉址

#### Scenario: 重新發布
- **GIVEN** 訪客先前曾被轉到 `/contact`
- **WHEN** 管理者發布合作邀約後，該訪客再次開啟 `/collaboration`
- **THEN** 訪客看到合作邀約頁

#### Scenario: 兩個頁面都未開啟
- **WHEN** 合作邀約未發布，且 `/contact` 已關閉
- **THEN** `/collaboration` 回應 404

### Requirement: Contact Page
系統 SHALL 提供 `/contact` 頁，對外名稱預設為「合作聯絡」，列出站點設定的聯絡 Email、已啟用的社群平台與選填的標題及說明，並在表單可用時顯示合作聯絡表單。
`showContact` 決定此頁是否發布。

#### Scenario: 只顯示已設定的聯絡方式
- **GIVEN** `showContact` 為 `true`
- **WHEN** 訪客開啟 `/contact`
- **THEN** 頁面顯示已設定的 Email 與社群平台，未設定的項目不顯示

#### Scenario: 關閉後不可開啟
- **GIVEN** `showContact` 為 `false`
- **WHEN** 訪客開啟 `/contact`
- **THEN** 系統回應 404

#### Scenario: 表單可用
- **GIVEN** `showContact` 為 `true`，且合作聯絡表單可用
- **WHEN** 訪客開啟 `/contact`
- **THEN** 頁面顯示表單，Email 與社群平台作為備用聯絡方式
- **AND** 只用鍵盤也能完成填寫與送出，狀態與錯誤可被輔助科技讀取

### Requirement: Theme Resolved Before First Paint
公開頁 SHALL 在首次繪製前決定深色或淺色，SHALL NOT 先顯示另一種顏色。

#### Scenario: 已選擇深色
- **GIVEN** 訪客先前選擇深色，系統為淺色
- **WHEN** 重新載入公開頁
- **THEN** 第一次繪製就是深色

#### Scenario: 停用 JavaScript
- **WHEN** 訪客停用 JavaScript 並使用深色系統
- **THEN** 公開頁以深色顯示

#### Scenario: 已選擇淺色
- **GIVEN** 訪客選擇淺色，系統為深色
- **WHEN** 開啟公開頁
- **THEN** 頁面維持淺色
