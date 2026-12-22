# blog-ui Specification

## Purpose
定義部落格前台網站以 Next.js 建置的基礎需求，包括頁面骨架與設計還原度、可切換的版型與預覽、導覽與頁首、首頁內容、文章列表與詳情頁體驗，以及表單互動、響應式與無障礙支援。
## Requirements
### Requirement: Next.js App Scaffold
The blog frontend SHALL use the latest LTS version of Next.js with the App Router and TypeScript, include a shared layout, and configure global styles and fonts that match the Figma design tokens.

#### Scenario: App Router and shared layout are present
- **WHEN** the project is generated,
- **THEN** it uses Next.js LTS with the App Router, a root layout, global styles, and configured web fonts aligned to the Figma file.

#### Scenario: Page routes reflect Figma screens
- **WHEN** navigating the site,
- **THEN** routes exist for every screen in the Figma file (landing/home, blog listing, blog post detail, category/tag filtered views, and any community/contact/newsletter screens).

### Requirement: Design Fidelity
The classic layout SHALL visually match the provided Figma design (Client-First Template 12 - Blog & Community) including typography, color palette, spacing, imagery, and component shapes.

#### Scenario: Desktop layout matches Figma
- **WHEN** viewing on desktop widths,
- **THEN** typography, spacing, imagery, and component arrangements match the Figma frames for desktop.

#### Scenario: Mobile layout matches Figma
- **WHEN** viewing on tablet and mobile widths,
- **THEN** the layout, typography scales, and stacking order match the Figma frames for smaller breakpoints.

### Requirement: Switchable Site Layouts
系統 SHALL 內建「經典」與「編輯風」兩種版型，由後台切換，不提供自由拖拉的頁面編輯器。版型 SHALL 控制
Header、首頁、Footer、配色與字級；文章總覽、文章、分類、標籤與搜尋頁沿用同一套結構，只套用該版型的
Header、Footer 與配色。兩種版型 SHALL 共用同一份內容與設定。

#### Scenario: 部署後維持經典版型
- **GIVEN** 管理者尚未選擇版型
- **WHEN** 訪客瀏覽任何公開頁
- **THEN** 系統顯示經典版型

#### Scenario: 切換版型
- **GIVEN** 管理者具有 `settings:manage` 權限
- **WHEN** 管理者在後台啟用另一種版型，或切回原版型
- **THEN** 所有公開頁改用該版型，不需重新部署
- **AND** 文章、分類與其他設定不變
- **AND** 系統留下記載前後版型的稽核紀錄

#### Scenario: 讀不到或無效的版型設定
- **WHEN** 版型或首頁設定的內容無效
- **THEN** 系統使用預設版面並記錄錯誤
- **AND** 資料庫無法讀取時，可快取的公開頁依「Failed reads are not cached」處理，不把預設版面存成正常結果

### Requirement: Layout Preview
管理者 SHALL 能在啟用前預覽任一版型。版型預覽與草稿文章預覽 SHALL 分開授權。

#### Scenario: 預覽只有管理者看得到
- **GIVEN** 具有 `settings:manage` 權限的管理者開始預覽編輯風
- **WHEN** 該管理者瀏覽公開頁
- **THEN** 頁面以編輯風顯示，並有可結束預覽的提示列
- **AND** 其他訪客仍看到目前啟用的版型
- **AND** 預覽頁不寫入共用快取

#### Scenario: 每次請求都重新確認權限
- **GIVEN** 瀏覽器仍保有預覽 cookie
- **WHEN** 使用者已登出，或已失去 `settings:manage` 權限
- **THEN** 系統顯示目前啟用的版型

#### Scenario: 預覽版型不會顯示未發布文章
- **GIVEN** 同時具有 `settings:manage` 與 `posts:write` 權限的管理者只開始了版型預覽
- **WHEN** 該管理者開啟草稿文章的網址
- **THEN** 系統回應 404

#### Scenario: 結束預覽
- **WHEN** 管理者結束預覽或登出
- **THEN** 版型預覽與草稿文章預覽都停止

### Requirement: Navigation and Header
The site SHALL provide a global navigation bar with logo/branding, primary links, call-to-action elements, and an optional signed-in account control, styled per design tokens with responsive behavior that avoids crowding.

#### Scenario: Desktop navigation mirrors Figma
- **WHEN** viewing on desktop,
- **THEN** the navbar shows logo, nav links, and CTA(s) in the order and styling from the design system with hover/focus states.

#### Scenario: Mobile navigation collapses
- **WHEN** viewing on mobile,
- **THEN** the navigation collapses into the mobile pattern shown in the design system (e.g., menu toggle/drawer) while preserving links and CTA access.

#### Scenario: Signed-in admin state stays cohesive
- **WHEN** an admin user is signed in on desktop,
- **THEN** the navbar SHALL present account information and actions as a compact control that preserves readable spacing for links and CTA buttons.

### Requirement: Landing Page Content
The classic layout's landing/home page SHALL render all hero, featured content, category highlights, and community/CTA sections depicted in the Figma file with correct copy structure and imagery placement. The editorial layout's homepage is defined by "Editorial Homepage Sections".

#### Scenario: Hero and featured sections render
- **WHEN** loading the landing page,
- **THEN** the hero, featured posts, category highlights, and CTA/community blocks render in the sequence and layout shown in Figma.

### Requirement: Editorial Homepage Sections
編輯風首頁 SHALL 由六個區塊組成：主視覺、編輯精選、知識主題、最新文章、關於、生活靈感。每個區塊的顯示、
排序、文案、圖片與連結 SHALL 可在後台調整；篇數與指定分類適用於文章清單類區塊。

#### Scenario: 區塊依後台設定顯示
- **WHEN** 管理者調整區塊的順序、開關、篇數或指定分類並儲存
- **THEN** 編輯風首頁依設定顯示，不需重新部署
- **AND** 只用鍵盤也能完成排序

#### Scenario: 文案與圖片只來自後台
- **GIVEN** 某個選填的標題、說明、按鈕、連結或圖片留空
- **WHEN** 顯示編輯風首頁、Header 或 Footer
- **THEN** 該項目不顯示，也不以程式內的行銷文案代替
- **AND** 示意圖中的區塊編號不顯示

#### Scenario: 沒有內容的區塊不顯示
- **WHEN** 文章清單類區塊沒有可公開的文章，或知識主題沒有可顯示的分類
- **THEN** 該區塊不顯示

#### Scenario: 編輯精選
- **GIVEN** 管理者依序指定最多三篇文章
- **WHEN** 顯示編輯精選
- **THEN** 第一篇為大圖，其餘為小圖
- **AND** 已刪除、改回草稿或尚未發布的文章不出現，其餘文章依序遞補，不留空格

#### Scenario: 最新文章
- **WHEN** 顯示最新文章
- **THEN** 清單排除生活文章與實戰案例，包含尚未分類的文章
- **AND** 篩選在查詢時完成，因此有足夠文章時固定顯示設定的篇數
- **AND** 尚未分類的文章不顯示「未分類」字樣

#### Scenario: 生活靈感
- **WHEN** 顯示生活靈感
- **THEN** 清單只含生活文章，並連到生活分類頁

### Requirement: Category Purpose
分類 SHALL 有「專業」或「生活」用途，預設為專業。用途與 `showInNav` 分開；`showInNav` 只供經典版型使用。

#### Scenario: 同時屬於兩種用途的文章
- **GIVEN** 一篇文章同時屬於專業與生活分類
- **WHEN** 顯示首頁文章清單
- **THEN** 系統以生活文章處理，且編輯者儲存時會看到提示

#### Scenario: 生活分類不進專業區
- **WHEN** 顯示編輯風的 Header、知識主題與最新文章
- **THEN** 不出現生活分類與生活文章
- **AND** 文章總覽仍顯示所有文章

### Requirement: Editorial Navigation
編輯風 Header SHALL 為單層：品牌、導覽項目、搜尋與深色模式切換，並保留手機選單與管理員入口。預設項目為
文章總覽、關於我、實戰案例、合作邀約、聯絡我；名稱、順序與顯示可在後台調整。

#### Scenario: 未發布的頁面不出現在導覽
- **GIVEN** 某個導覽項目指向的頁面未發布，或沒有任何已發布的實戰案例
- **WHEN** 顯示 Header
- **THEN** 該項目不顯示
- **AND** 文章總覽與關於我沿用既有的 `showBlogLink` 與 `showAbout`，不另設開關

#### Scenario: 手機導覽
- **WHEN** 以手機寬度瀏覽
- **THEN** Header 維持單層，導覽項目收進可用鍵盤操作的選單

### Requirement: Editorial Footer
編輯風 Footer SHALL 整合電子報、社群平台、聯絡資訊、版權與隱私權說明，並沿用既有的電子報元件與開關。

#### Scenario: 每頁最多一個訂閱表單
- **WHEN** 顯示已有訂閱表單的文章頁，或電子報確認與管理頁
- **THEN** Footer 不顯示訂閱表單
- **AND** 確認與管理頁不載入人機驗證

### Requirement: Blog Listing Experience
The blog listing SHALL display posts in the card/list style from Figma, including cover imagery, titles, excerpts, authors, dates, categories/tags, and pagination or load-more controls as designed.

#### Scenario: Posts render with metadata
- **WHEN** visiting the blog listing,
- **THEN** each post shows its image, title, excerpt, author, date, and category/tag chips using the Figma card styling.

#### Scenario: Pagination or continuation matches design
- **WHEN** posts span multiple pages,
- **THEN** navigation (pagination or load more) follows the Figma style and allows moving between sets.

### Requirement: Post Detail Experience
The blog detail page SHALL render the hero/media, title, author/date metadata, rich content body, inline media, and related/next-read sections consistent with the site design. When the post has `allowRawHtml = true`, the content body SHALL instead render inside an isolated `<iframe sandbox="allow-scripts" srcDoc>` that preserves the post's own embedded CSS, unaffected by and not leaking into the site's global styles. The raw HTML content stage SHALL use a near-viewport-width layout with a 16px maximum gutter on each side and no fixed 280px article sidebar; hero, metadata, sharing, tags, and related content SHALL retain the standard `section-shell` layout before or after the raw content.

#### Scenario: Post body displays rich content
- **WHEN** opening a normal post detail
- **THEN** the hero/media, metadata, headings, paragraphs, lists, quotes, images, and CTA/sidebar elements render per the existing site layout

#### Scenario: Related content surfaces
- **WHEN** reaching the end of a post
- **THEN** related or recommended posts appear as designed

#### Scenario: Raw HTML post renders in an isolated iframe
- **GIVEN** a post with `allowRawHtml = true` containing custom `<style>` rules
- **WHEN** opening that post's detail page
- **THEN** the content body renders inside an isolated iframe showing the post's own styling
- **AND** it is unaffected by the site's global `.wysiwyg` styles
- **AND** hero, metadata, sharing, tags, and related sections render outside the iframe

#### Scenario: Raw HTML desktop content uses near-viewport width
- **GIVEN** the layout viewport is 1903px wide and the post has `allowRawHtml = true`
- **WHEN** the raw content stage is rendered
- **THEN** its parent content frame SHALL have a computed width of at least 1871px
- **AND** each outer gutter SHALL be no greater than 16px
- **AND** no fixed article sidebar SHALL reduce the iframe width

#### Scenario: Author HTML controls the inner canvas
- **GIVEN** a raw post contains responsive `auto-fit/minmax()` grids and its own inline spacing
- **WHEN** the iframe srcdoc renders
- **THEN** the system SHALL NOT add an inner content max-width or horizontal body padding
- **AND** the author grid SHALL calculate against the iframe's full available width

#### Scenario: Site utilities follow wide raw content
- **GIVEN** a raw HTML post also has sharing controls, tags, or follow-up discovery modules
- **WHEN** the post detail is rendered
- **THEN** those modules SHALL appear after the wide iframe content rather than reserving a fixed column beside it

### Requirement: Forms and Engagement
The site SHALL include a newsletter subscription form with
accessible validation, submitting, confirmation, and recoverable error states. The newsletter form
SHALL require name, valid email, and a completed Google reCAPTCHA v2 checkbox; it SHALL submit to a
server-verified, rate-limited API and only report success after the server returns the generic
persisted-or-already-subscribed result. The interface SHALL NOT reveal whether an email was already
subscribed. Every input SHALL have a visible, programmatically associated label; focus SHALL move to
the first invalid field or error summary after failure, and submitting/success/error/rate-limit
states SHALL be announced through `aria-live`. The site has no contact or community form; contact
details are published on the contact page.

#### Scenario: Newsletter subscription succeeds
- **GIVEN** a visitor enters a valid name and email and completes the reCAPTCHA v2 checkbox
- **WHEN** the server accepts the subscription or the normalized email was already subscribed
- **THEN** the form displays the same accessible generic success confirmation and prevents an
  accidental duplicate submission while the request is pending

#### Scenario: Newsletter fields and CAPTCHA are validated
- **GIVEN** the name or email is invalid, or the reCAPTCHA checkbox is incomplete
- **WHEN** the visitor attempts to submit the newsletter form
- **THEN** the form displays field-level or CAPTCHA guidance, moves focus appropriately, and does
  not display a false success state

#### Scenario: Newsletter service failure is recoverable
- **GIVEN** CAPTCHA configuration is missing, verification is unavailable, the request is rate
  limited, or the server rejects the request
- **WHEN** the newsletter submission completes
- **THEN** the form displays an accessible, non-sensitive retry or wait message and preserves the
  user's non-secret input where safe, resets an expired or failed CAPTCHA token, and provides a
  keyboard-accessible way to load or complete the checkbox again

#### Scenario: Newsletter status is announced without replacing labels
- **WHEN** the newsletter request enters submitting, success, validation-error, provider-error, or
  rate-limited state
- **THEN** visible labels remain associated with their inputs, the status is announced via
  `aria-live`, and keyboard focus moves only when needed to recover from an error

#### Scenario: No form pretends to submit
- **WHEN** a visitor views any public page
- **THEN** every form shown SHALL send its data to the server, and the page SHALL NOT report success for a request that was never sent

### Requirement: Responsiveness and Accessibility
The UI SHALL be responsive across common breakpoints and include accessible semantics, focus states, and keyboard navigation aligned with the design. Raw HTML content SHALL keep its outer iframe within the layout viewport at tablet and mobile widths even when author HTML has intrinsic fixed-width content.

#### Scenario: Responsive breakpoints hold fidelity
- **WHEN** resizing between desktop, tablet, and mobile widths
- **THEN** content reflows without overlap and matches the intended layout for each breakpoint

#### Scenario: Raw HTML frame does not overflow the outer page on mobile
- **GIVEN** a raw HTML article contains a wide image, grid, or fixed-width element
- **WHEN** viewing the article at mobile width
- **THEN** the iframe outer frame SHALL remain within the layout viewport
- **AND** the outer page SHALL NOT gain a horizontal scrollbar

#### Scenario: Interactive elements are accessible
- **WHEN** using keyboard navigation or screen readers
- **THEN** interactive elements including links, buttons, form controls, mode selectors, media controls, and optional TOC controls SHALL expose accessible labels and focus outlines consistent with the design

#### Scenario: Both layouts pass the same checks
- **WHEN** the homepage is viewed in either layout at 375, 768, and 1280px, in light and dark mode
- **THEN** the page SHALL NOT scroll horizontally or overlap content
- **AND** text contrast SHALL meet WCAG 2.1 AA

