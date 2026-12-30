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
系統 SHALL 內建多種版型，至少包含「經典」「編輯風」與「筆記風」，由後台切換，不提供自由拖拉的頁面編輯器。版型 SHALL 控制
Header、首頁、Footer、配色與字級；文章總覽、文章、分類、標籤與搜尋頁沿用同一套結構，並套用該版型的
Header、Footer 與配色，版型也可調整這些內頁的底色、外框、卡片、按鈕與表單樣式。所有版型 SHALL 共用同一份內容與設定。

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
- **THEN** 系統使用預設版面並記錄錯誤，包含已儲存但目前程式不認得的版型
- **AND** 資料庫無法讀取時，可快取的公開頁依「Failed reads are not cached」處理，不把預設版面存成正常結果

#### Scenario: 後台列出所有內建版型
- **WHEN** 管理者開啟外觀設定
- **THEN** 每種內建版型都顯示名稱與說明，且都可以預覽與啟用

#### Scenario: 切回先前的版型
- **GIVEN** 管理者在某個版型調整過共用的首頁設定
- **WHEN** 管理者切換到其他版型後再切回
- **THEN** 首頁設定保持最後儲存的內容，不需重新輸入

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
編輯風與筆記風首頁 SHALL 使用相同的區塊，至少包含主視覺、編輯精選、知識主題、最新文章、關於與生活靈感。每個區塊的顯示、
排序、文案、圖片與連結 SHALL 可在後台調整；篇數與指定分類適用於文章清單類區塊。

#### Scenario: 區塊依後台設定顯示
- **WHEN** 管理者調整區塊的順序、開關、篇數或指定分類並發布
- **THEN** 編輯風與筆記風首頁依設定顯示，不需重新部署
- **AND** 只用鍵盤也能完成排序

#### Scenario: 文案與圖片只來自後台
- **GIVEN** 某個選填的眉標、標題、說明、貼紙文字、按鈕、連結或圖片留空
- **WHEN** 顯示編輯風或筆記風的首頁、Header 或 Footer
- **THEN** 該項目不顯示，也不以程式內的行銷文案代替
- **AND** 示意圖中的區塊編號不顯示

#### Scenario: 沒有內容的區塊不顯示
- **WHEN** 文章清單類區塊沒有可公開的文章，或知識主題沒有可顯示的分類；沒有公開文章的分類不列入知識主題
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
- **AND** 發布時間相同的文章每次以相同順序顯示

#### Scenario: 生活靈感
- **WHEN** 顯示生活靈感
- **THEN** 清單只含生活文章，並連到生活文章總覽 `/life`

#### Scenario: 最新文章排除編輯精選
- **GIVEN** 「排除編輯精選」已開啟，且編輯精選區有顯示
- **WHEN** 顯示最新文章
- **THEN** 目前顯示中的精選文章不重複出現，且有足夠文章時仍顯示設定的篇數

#### Scenario: 關閉排除
- **WHEN** 管理者關閉「排除編輯精選」，或編輯精選區未顯示
- **THEN** 最新文章不排除任何精選文章

#### Scenario: 首頁專用封面
- **GIVEN** 管理者為某篇精選文章指定首頁專用封面與替代文字
- **WHEN** 顯示編輯精選
- **THEN** 該篇使用專用封面，文章本身與其他頁面的封面不變
- **AND** 缺少替代文字時不能儲存

#### Scenario: 滿三篇時更換文章
- **GIVEN** 編輯精選已有三篇文章
- **WHEN** 管理者在第二篇按「更換文章」並選擇另一篇
- **THEN** 新文章取代第二篇的位置，第一、三篇不變
- **AND** 原文章的首頁專用封面一併清除，已選的文章不可重複選取

#### Scenario: 尚未選滿三篇
- **WHEN** 管理者只選了一或兩篇精選，或選取的文章已不公開
- **THEN** 後台提示目前會顯示的篇數與不顯示的文章，但仍可儲存與發布

### Requirement: Category Purpose
分類 SHALL 有「專業」「生活」或「隱藏」用途，預設為專業。用途與 `showInNav` 分開；`showInNav` 只供經典版型使用。

#### Scenario: 同時屬於兩種用途的文章
- **GIVEN** 一篇文章同時屬於專業與生活分類
- **WHEN** 顯示首頁文章清單
- **THEN** 系統以生活文章處理，且編輯者儲存時會看到提示

#### Scenario: 生活分類不進專業區
- **WHEN** 顯示編輯風的 Header、知識主題與最新文章
- **THEN** 不出現生活分類與生活文章
- **AND** 文章總覽同樣不列出生活分類與生活文章，生活文章改由 `/life` 瀏覽

#### Scenario: 隱藏分類
- **WHEN** 管理者將分類設為隱藏
- **THEN** 該分類不出現在任何版型的導覽、首頁主題、篩選與文章標示，分類網址回應 404
- **AND** 後台仍可選用與編輯該分類

#### Scenario: 隱藏分類中的文章
- **GIVEN** 一篇已發布文章只屬於隱藏分類
- **WHEN** 訪客瀏覽文章總覽、最新文章、搜尋或文章網址
- **THEN** 文章照常顯示，但不顯示該分類名稱

### Requirement: Editorial Navigation
編輯風與筆記風 Header SHALL 為單層：品牌、導覽項目、搜尋（搜尋入口開啟時）與深色模式切換，並保留手機選單與管理員入口。預設項目為
文章總覽、關於我、實戰案例、合作聯絡，合作邀約預設不顯示；名稱、順序與顯示可在後台調整。

#### Scenario: 未發布的頁面不出現在導覽
- **GIVEN** 某個導覽項目指向的頁面未發布，或沒有任何已發布的實戰案例
- **WHEN** 顯示 Header
- **THEN** 該項目不顯示
- **AND** 文章總覽與關於我沿用既有的 `showBlogLink` 與 `showAbout`，不另設開關

#### Scenario: 手機導覽
- **WHEN** 以手機寬度瀏覽
- **THEN** Header 維持單層，導覽項目收進可用鍵盤操作的選單

#### Scenario: 已儲存的導覽設定
- **GIVEN** 管理者先前已儲存導覽名稱與順序
- **WHEN** 系統更新預設項目
- **THEN** 已儲存的設定保持不變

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

### Requirement: Homepage Settings Survive Section Changes
系統 SHALL 在可用的首頁區塊或導覽項目增減時，保留其他已儲存的內容與順序。

#### Scenario: 新增區塊後讀取舊設定
- **GIVEN** 管理者先前已儲存首頁設定，且設定中沒有新區塊
- **WHEN** 顯示首頁或開啟編輯畫面
- **THEN** 原有文案、圖片、開關與順序不變，新區塊出現在預設位置

#### Scenario: 退版後讀取較新的設定
- **GIVEN** 已儲存的設定含有目前程式不認得的區塊
- **WHEN** 顯示首頁
- **THEN** 系統略過該區塊並記錄，其他區塊照常顯示

### Requirement: Blog Category Filter Links
文章總覽的分類篩選 SHALL 使用分類 slug 組成網址，並 SHALL 繼續接受以分類名稱組成的既有網址。

#### Scenario: 名稱與 slug 不同的分類
- **GIVEN** 某分類的名稱與 slug 不同，且有已發布文章
- **WHEN** 訪客在文章總覽點選該分類
- **THEN** 頁面列出該分類的文章，並標示目前選取的分類

#### Scenario: 分類改名
- **GIVEN** 管理者只修改分類名稱
- **WHEN** 訪客開啟先前以 slug 組成的篩選網址
- **THEN** 頁面仍列出該分類的文章

#### Scenario: 以名稱組成的舊網址
- **WHEN** 訪客開啟以目前分類名稱組成的篩選網址
- **THEN** 頁面列出該分類的文章
- **AND** canonical 指向以 slug 組成的網址

#### Scenario: 不存在的分類
- **WHEN** 篩選參數不符合任何使用中的分類
- **THEN** 頁面顯示找不到文章的說明與清除篩選的連結

### Requirement: Notebook Layout
系統 SHALL 內建「筆記風」版型，與編輯風共用首頁內容、導覽與頁尾設定，並提供淺色與深色模式。部署此版型 SHALL NOT 改變目前啟用的版型。

#### Scenario: 部署後不自動切換
- **WHEN** 包含筆記風的版本部署完成
- **THEN** 訪客看到的版型與部署前相同

#### Scenario: 從編輯風切換到筆記風
- **GIVEN** 編輯風首頁已設定文案、精選與主題
- **WHEN** 管理者啟用筆記風
- **THEN** 相同內容以筆記風顯示，不需重新設定

#### Scenario: 最新文章排法
- **WHEN** 筆記風首頁顯示最新文章
- **THEN** 第一篇以大卡顯示，其餘以清單顯示，任何篇數都不留下空格

#### Scenario: 文章沒有封面
- **WHEN** 筆記風首頁顯示沒有封面的文章
- **THEN** 卡片以文字呈現，不出現破圖或空白圖框

#### Scenario: 內頁風格一致
- **GIVEN** 筆記風已啟用
- **WHEN** 訪客瀏覽文章、案例、關於我、合作聯絡與生活文章
- **THEN** 各頁使用相同的底色、內容寬度、標題層級、卡片、按鈕與表單樣式

#### Scenario: 其他版型不變
- **WHEN** 啟用經典版或編輯風
- **THEN** 首頁與內頁不套用筆記風配色

#### Scenario: 互動狀態
- **WHEN** 連結、按鈕、導覽或表單處於目前頁面、焦點、錯誤、成功、載入或空資料狀態
- **THEN** 狀態以文字或圖示表達，不只依靠顏色

#### Scenario: 手機與無障礙
- **WHEN** 以 320、375 或 768 像素寬度瀏覽筆記風
- **THEN** 沒有水平捲動，所有文章與連結都可到達
- **AND** 全頁只有一個主標題，文字對比符合 WCAG AA，裝飾圖形不被輔助科技讀出

#### Scenario: 頁尾不放訂閱表單
- **GIVEN** 電子報訂閱已開啟，且筆記風已啟用
- **WHEN** 訪客瀏覽首頁或文章總覽
- **THEN** 頁尾不顯示訂閱表單，也不載入人機驗證
- **AND** 文章與案例內頁仍可訂閱

### Requirement: Default Knowledge Categories
系統 SHALL 在缺少時補上「社群與內容」「品牌與設計」兩個專業分類與「生活靈感」生活分類，且 SHALL NOT 修改或還原既有分類。

#### Scenario: 已有相同名稱或 slug
- **GIVEN** 已有同名或同 slug 的分類，包含已刪除的分類
- **WHEN** 套用預設資料
- **THEN** 該分類保持原狀，也不建立重複項目

#### Scenario: 尚無文章的新分類
- **WHEN** 預設分類還沒有公開文章
- **THEN** 該分類可在後台選用，但不出現在首頁知識主題，也不出現在文章總覽與生活文章總覽的分類篩選

### Requirement: Blog Tag Filter Shows Usable Tags
文章總覽的標籤篩選 SHALL 只列出至少有一篇公開文章的標籤，標籤數量 SHALL 與列出的項目一致。

#### Scenario: 只用於案例或草稿的標籤
- **GIVEN** 某標籤只用於案例、草稿、排程中或已刪除的文章
- **WHEN** 訪客瀏覽文章總覽
- **THEN** 該標籤不出現在篩選清單，也不計入標籤數量

#### Scenario: 後台仍可使用
- **WHEN** 編輯者替文章或案例選擇標籤
- **THEN** 所有未刪除的標籤都可選用
