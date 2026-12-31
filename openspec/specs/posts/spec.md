# posts Specification

## Purpose
定義文章（posts）管理相關的核心需求，包括版本歷史儲存與還原、列表多選與批次操作、後台搜尋、排程發佈、狀態管理、匯入匯出、SEO 自訂欄位，以及列表查詢的授權範圍、資料精簡與分頁上限控制。

## Requirements

### Requirement: Post Version Storage
The system SHALL automatically save a version when a post is updated. Each version SHALL preserve the content, the raw HTML presentation settings that determine how that content is edited and rendered, and the post's cover image, reading time, featured flag, SEO fields, categories, and tags.

#### Scenario: Auto-save version on update
- **WHEN** a post content, title, excerpt, cover image, reading time, featured flag, SEO field, category, tag, `allowRawHtml`, or `showRawHtmlToc` value is updated
- **THEN** the previous version SHALL be saved to the PostVersion table before the update

#### Scenario: Version metadata
- **WHEN** a version is saved
- **THEN** it SHALL include title, content, excerpt, `allowRawHtml`, `showRawHtmlToc`, cover image, reading time, featured flag, SEO fields, categories, tags, the slug at that time, createdAt, and editor info

#### Scenario: Import overwrite keeps the previous version
- **WHEN** an import overwrites an existing post
- **THEN** the previous version SHALL be saved before the overwrite, attributed to the importing admin

### Requirement: Version History List
The system SHALL display a list of versions for each post and SHALL provide enough version data to preview the content with the authoring and presentation settings active at that version.

#### Scenario: View version history
- **WHEN** an admin views a post's version history
- **THEN** the system SHALL display all saved versions sorted by date

#### Scenario: Version preview
- **WHEN** an admin clicks on a version
- **THEN** the system SHALL display the version content
- **AND** the preview SHALL use that version's `allowRawHtml` and `showRawHtmlToc` values

### Requirement: Version Restore
The system SHALL allow restoring a post to a previous version, including the raw HTML authoring mode and system TOC preference stored with that version. Restore SHALL NOT change the slug, publication status, or publication time. Restoring a published post SHALL place the version in its unpublished changes instead of changing the public content.

#### Scenario: Restore to version
- **WHEN** an admin selects restore on a version of a post that is not published
- **THEN** the post title, excerpt, content, `allowRawHtml`, and `showRawHtmlToc` SHALL be replaced with the version values
- **AND** cover image, reading time, featured flag, SEO fields, categories, and tags SHALL be replaced when the version contains them

#### Scenario: Restore creates new version
- **WHEN** a post that is not published is restored
- **THEN** every versioned field of the current post SHALL be saved as a new version before restore

#### Scenario: Restore a version saved before the expanded fields existed
- **GIVEN** a version that does not contain the cover image, SEO, category, or tag fields
- **WHEN** an admin restores that version
- **THEN** those fields SHALL keep their current values
- **AND** the UI SHALL tell the admin which fields the version does not contain

#### Scenario: Version refers to deleted categories or tags
- **WHEN** a version contains a category or tag that has since been deleted
- **THEN** the restore SHALL skip that relation and report it, without restoring the category or tag

#### Scenario: 還原已發布的文章
- **WHEN** 編輯者還原已發布文章的歷史版本
- **THEN** 選定內容成為未發布的變更，前台不變；發布時才把當時的公開內容存成版本
- **AND** 已有未發布的變更時，確認取代後才還原

#### Scenario: 已撤回公開的案例資料
- **WHEN** 還原的版本含有目前已設為不公開的品牌名稱或成果數字
- **THEN** 還原後仍維持不公開

### Requirement: Post List Multi-select
The system SHALL support selecting multiple posts in the admin post list.

#### Scenario: Select individual post
- **WHEN** an admin clicks a post checkbox
- **THEN** the post SHALL be selected/deselected

#### Scenario: Select all posts
- **WHEN** an admin clicks the header checkbox
- **THEN** all posts on the current page SHALL be selected/deselected

#### Scenario: Show batch toolbar
- **WHEN** at least one post is selected
- **THEN** a batch action toolbar SHALL appear

#### Scenario: Select-all accessible name reflects current-page scope
- **GIVEN** a keyboard or screen-reader user encounters the select-all header checkbox
- **WHEN** its accessible name (aria-label) is announced
- **THEN** the name SHALL describe selecting the posts on the current page, matching what the control actually does
- **AND** it SHALL NOT announce that it selects all filtered posts across pages

### Requirement: Batch Action Toolbar
The system SHALL display a toolbar when posts are selected.

#### Scenario: Show selected count
- **WHEN** posts are selected
- **THEN** the toolbar SHALL show how many posts are selected

#### Scenario: Batch publish action
- **WHEN** an admin clicks publish in the toolbar
- **THEN** selected draft posts SHALL be published

#### Scenario: Batch delete action
- **WHEN** an admin clicks delete and confirms
- **THEN** selected posts SHALL be soft-deleted

---

### Requirement: Admin Post Search
The system SHALL provide bounded server-side search over post title and slug, preserve search state in the URL, and allow the search to be cleared.

#### Scenario: Search by title
- **WHEN** an admin enters a title query
- **THEN** the post list SHALL show matching bounded results and preserve the query in the URL

#### Scenario: Clear search
- **WHEN** an admin clears the active query
- **THEN** the list SHALL return to the unfiltered first page

#### Scenario: Search by slug
- **WHEN** an admin enters a complete or partial slug
- **THEN** matching posts SHALL be included in the result

### Requirement: Scheduled Post Publishing
The system SHALL support scheduling posts for future publication.

#### Scenario: Schedule a post for future
- **WHEN** an admin sets publishedAt to a future date and status to SCHEDULED
- **THEN** the post SHALL remain unpublished until the scheduled time

#### Scenario: Auto-publish scheduled posts
- **WHEN** the current time reaches or exceeds a scheduled post's publishedAt
- **THEN** the system SHALL automatically change the status to PUBLISHED

#### Scenario: View scheduled posts in admin
- **WHEN** an admin views the post list
- **THEN** scheduled posts SHALL be displayed with a visual indicator

### Requirement: Default Publish Time
Whenever a write leaves a post or case PUBLISHED without a publishedAt, the system SHALL store the current time (whole seconds) as publishedAt within the same write. Except for the cases below that clear it, an existing publishedAt SHALL NOT be replaced, and DRAFT or SCHEDULED content SHALL NOT be given a time.

#### Scenario: Publish without a time
- **WHEN** content without a publishedAt is published by creating, updating, publishing unpublished changes, batch publishing, or importing
- **THEN** publishedAt SHALL be the time of that write
- **AND** public lists, RSS, sitemap, and structured data SHALL use the same time

#### Scenario: Keep an existing time
- **WHEN** content that already has a publishedAt is returned to draft and published again, or overwritten by an import file without a time
- **THEN** publishedAt SHALL remain unchanged
- **AND** a future publishedAt SHALL still be treated as scheduled

#### Scenario: Omit or clear the time in an update request
- **WHEN** an update request omits publishedAt
- **THEN** the existing publishedAt SHALL be kept
- **AND** an explicit `null` SHALL clear it before the publish rule above applies

#### Scenario: Schedule without a time
- **WHEN** an update request omits publishedAt, or an overwriting import file has no time, and its status is SCHEDULED
- **THEN** the existing publishedAt SHALL be kept only if it is in the future
- **AND** otherwise publishedAt SHALL be stored as `null`, so the next scheduled check does not publish the content

#### Scenario: Clear the time of public content
- **WHEN** an admin clears publishedAt in the unpublished changes and publishes them
- **THEN** publishedAt SHALL be the time of that publish

#### Scenario: Editor shows the stored time
- **WHEN** the system fills in publishedAt while the editor stays open
- **THEN** the editor SHALL show the stored time without reporting unsaved changes
- **AND** later saves SHALL keep that time

### Requirement: Post Status
The PostStatus enum SHALL include the following values:
- DRAFT - Work in progress, not visible to public
- PUBLISHED - Live and visible to public
- SCHEDULED - Pending automatic publication at publishedAt time

#### Scenario: Status transitions
- **WHEN** a post status changes from DRAFT to SCHEDULED
- **THEN** the system SHALL validate that publishedAt is a future date

#### Scenario: Cancel scheduled publication
- **WHEN** an admin changes status from SCHEDULED to DRAFT
- **THEN** the post SHALL no longer be auto-published

### Requirement: Export Posts
The system SHALL allow exporting posts to portable formats. JSON fields and Markdown frontmatter SHALL include `allowRawHtml` and `showRawHtmlToc` so exported raw HTML articles retain their authoring and presentation behavior when imported again.

#### Scenario: Export to JSON
- **WHEN** an admin selects export to JSON
- **THEN** selected posts SHALL be downloaded as a JSON file
- **AND** every exported post SHALL include boolean `allowRawHtml` and `showRawHtmlToc` fields

#### Scenario: Export to Markdown
- **WHEN** an admin selects export to Markdown
- **THEN** selected posts SHALL be downloaded as a ZIP of Markdown files
- **AND** every Markdown frontmatter block SHALL include `allowRawHtml` and `showRawHtmlToc`

#### Scenario: Export all
- **WHEN** an admin selects export all
- **THEN** all posts SHALL be included in the export
- **AND** the two raw HTML presentation flags SHALL be included for every post

#### Scenario: Exported raw settings round-trip
- **GIVEN** an exported post has `allowRawHtml = true` and an explicit `showRawHtmlToc` value
- **WHEN** the exported data is imported into the system
- **THEN** both values SHALL remain unchanged

### Requirement: Import Posts
The system SHALL allow importing posts from files and SHALL parse `allowRawHtml` and `showRawHtmlToc` from JSON fields or Markdown frontmatter. Missing presentation flags in legacy files SHALL default to `false`; invalid non-boolean values SHALL produce a validation error rather than enabling raw behavior through coercion.

#### Scenario: Import from JSON
- **WHEN** an admin uploads a JSON file
- **THEN** posts SHALL be created from the file content
- **AND** valid boolean `allowRawHtml` and `showRawHtmlToc` values SHALL be preserved

#### Scenario: Import from Markdown
- **WHEN** an admin uploads Markdown files
- **THEN** posts SHALL be created with title from frontmatter
- **AND** valid raw HTML presentation flags from frontmatter SHALL be preserved

#### Scenario: Import preview
- **WHEN** an admin uploads a file
- **THEN** a preview of posts to be imported SHALL be shown
- **AND** the preview SHALL identify the selected authoring mode and system TOC state

#### Scenario: Duplicate handling
- **WHEN** a post with the same slug exists
- **THEN** the system SHALL offer skip/overwrite options
- **AND** overwrite SHALL apply the imported `allowRawHtml` and `showRawHtmlToc` values

#### Scenario: Legacy import uses safe defaults
- **GIVEN** an import file does not contain `allowRawHtml` or `showRawHtmlToc`
- **WHEN** the file is validated and imported
- **THEN** both values SHALL default to `false`

#### Scenario: Invalid raw flags are rejected
- **GIVEN** an import file contains a non-boolean raw HTML presentation flag
- **WHEN** the file is validated
- **THEN** the system SHALL report a validation error for that post
- **AND** SHALL NOT coerce the invalid value into an enabled raw mode

### Requirement: SEO Custom Fields
The system SHALL allow customizing SEO metadata for each post.

#### Scenario: Set custom meta title
- **WHEN** an admin sets a custom SEO title for a post
- **THEN** the page SHALL use the custom title in the HTML title tag

#### Scenario: Set custom meta description
- **WHEN** an admin sets a custom SEO description
- **THEN** the page SHALL use the custom description in the meta description tag

#### Scenario: Set custom OG image
- **WHEN** an admin sets a custom OG image
- **THEN** social share previews SHALL display the custom image

#### Scenario: Fallback to defaults
- **WHEN** SEO fields are not set
- **THEN** the system SHALL use the post title and excerpt as defaults

---

### Requirement: Batch Operations
The system SHALL support batch operations on posts.

#### Scenario: Select multiple posts
- **WHEN** an admin checks multiple posts in the list
- **THEN** batch action buttons SHALL become available

#### Scenario: Batch publish
- **WHEN** an admin selects posts and clicks "Publish"
- **THEN** the selected DRAFT posts that pass the publish readiness check SHALL change to PUBLISHED
- **AND** the others SHALL remain drafts and be reported with their reasons

#### Scenario: Batch delete
- **WHEN** an admin selects posts and clicks "Delete"
- **THEN** all selected posts SHALL be soft-deleted

### Requirement: Batch Post Operations
The system SHALL support batch operations on multiple posts and SHALL distinguish changed, unchanged, and failed items in the result.

#### Scenario: Select multiple posts
- **WHEN** an admin checks multiple posts in the list
- **THEN** a batch action toolbar SHALL appear

#### Scenario: Batch publish
- **WHEN** an admin selects posts and clicks batch publish
- **THEN** the selected DRAFT posts that pass the publish readiness check SHALL change to PUBLISHED
- **AND** the others SHALL remain drafts and be reported with their reasons

#### Scenario: Batch set to draft
- **WHEN** an admin selects posts and clicks batch set to draft
- **THEN** all selected PUBLISHED posts SHALL change to DRAFT

#### Scenario: Batch delete
- **WHEN** an admin selects posts and confirms deletion
- **THEN** all selected posts SHALL be soft-deleted

#### Scenario: Batch action on posts already in the target status
- **GIVEN** an admin selects a mix of posts where some already have the target status (e.g. already-PUBLISHED posts in a batch publish)
- **WHEN** the batch action runs and those posts match zero rows to update
- **THEN** the already-in-target-status posts SHALL be reported as unchanged/skipped, NOT counted as failures
- **AND** they SHALL NOT be re-selected or presented to the admin as failed items

### Requirement: Post List Loads Summary Only
The system SHALL load summary fields for post lists and SHALL NOT fetch full `Post.content` for list views.

#### Scenario: List views do not load full content
- **GIVEN** an admin or visitor views a post list (e.g. blog list, admin list, related posts)
- **WHEN** the system queries posts for the list
- **THEN** it SHALL fetch only summary fields (title, excerpt, metadata, relations as needed)
- **AND** it SHALL NOT fetch `Post.content`

#### Scenario: Post detail loads full content
- **GIVEN** a visitor opens a post detail page
- **WHEN** the system queries the post by slug/id
- **THEN** it SHALL include `Post.content` for rendering

### Requirement: Post By-ID Read Authorization
系統 SHALL 對 `GET /api/posts/[id]` 依文章狀態進行授權檢查：僅 `status = PUBLISHED` 的文章可被任何呼叫者讀取；`DRAFT` 或 `SCHEDULED` 狀態的文章僅允許具備 `posts:read`（或等同後台讀取）權限的已登入使用者讀取，其餘一律視為不存在。

#### Scenario: Anonymous user cannot read a draft post by ID
- **GIVEN** 一篇文章狀態為 `DRAFT`
- **WHEN** 未登入的使用者以該文章 ID 呼叫 `GET /api/posts/[id]`
- **THEN** 系統回傳 404，且不揭露該文章存在

#### Scenario: Anonymous user cannot read a scheduled post by ID
- **GIVEN** 一篇文章狀態為 `SCHEDULED`
- **WHEN** 未登入的使用者以該文章 ID 呼叫 `GET /api/posts/[id]`
- **THEN** 系統回傳 404，且不揭露該文章存在

#### Scenario: Authenticated user without posts:read permission cannot read a draft post
- **GIVEN** 使用者已登入但不具備 `posts:read` 權限
- **WHEN** 該使用者以某 `DRAFT` 文章 ID 呼叫 `GET /api/posts/[id]`
- **THEN** 系統回傳 404

#### Scenario: Authenticated user with posts:read permission can read a draft post
- **GIVEN** 使用者已登入且具備 `posts:read` 權限
- **WHEN** 該使用者以某 `DRAFT` 文章 ID 呼叫 `GET /api/posts/[id]`
- **THEN** 系統回傳該文章內容

#### Scenario: Anyone can read a published post by ID
- **GIVEN** 一篇文章狀態為 `PUBLISHED`
- **WHEN** 任何呼叫者（含未登入）以該文章 ID 呼叫 `GET /api/posts/[id]`
- **THEN** 系統回傳該文章內容

### Requirement: Post By-ID Response Excludes Author Credentials
系統 SHALL 確保 `GET /api/posts/[id]` 的成功回應資料經過白名單映射，不得包含作者的憑證或機敏個資欄位（包含但不限於 `password`、密碼雜湊）。

#### Scenario: Response omits author password hash
- **WHEN** 任何呼叫者成功取得 `GET /api/posts/[id]` 的回應
- **THEN** 回應內容中不存在 `author.password` 或任何形式的密碼雜湊欄位

#### Scenario: Response does not leak raw domain object
- **WHEN** `GET /api/posts/[id]` 回傳成功回應
- **THEN** 回應資料 SHALL 為經過白名單 DTO 映射後的結果，而非未過濾的 domain/Prisma 物件序列化

### Requirement: Bounded Post List Queries
Post list queries SHALL enforce bounded page size and SHALL support server-side status, category, tag, featured, sort, and pagination parameters for authorized admin consumers.

#### Scenario: Admin post list is bounded
- **WHEN** an admin requests the post list with missing, invalid, or excessive pagination values
- **THEN** the application layer SHALL apply deterministic defaults and maximum bounds before repository access

#### Scenario: Admin filters and sorts posts
- **WHEN** an admin applies supported filters or sorting
- **THEN** the server SHALL return only the matching page and total count
- **AND** the URL SHALL represent the applied state

#### Scenario: Public post list is bounded
- **WHEN** an anonymous user requests published posts
- **THEN** the repository SHALL receive a bounded query that cannot expose drafts, scheduled posts, or deleted posts

### Requirement: Recoverable Post Removal
The admin post workflow SHALL expose soft-deleted posts in a trash view and SHALL allow authorized recovery before permanent retention cleanup.

#### Scenario: Admin moves a post to trash
- **WHEN** an authorized admin confirms deletion of a post
- **THEN** the post SHALL disappear from active lists and appear in trash
- **AND** the operation result SHALL identify success or failure per target

### Requirement: Cover Alternative Text
文章與實戰案例 SHALL 可設定封面替代文字；留空時 SHALL 使用標題。

#### Scenario: 顯示封面
- **WHEN** 訪客瀏覽有封面的文章或案例
- **THEN** 輔助科技讀出封面替代文字，未填寫時讀出標題

#### Scenario: 版本與搬移
- **WHEN** 管理者還原文章版本，或匯出後再匯入
- **THEN** 封面替代文字一併保留
- **AND** 沒有此欄位的舊匯出檔仍可匯入

### Requirement: Publish Readiness Check
The system SHALL reject making a post or case public or scheduled when it is not ready, SHALL evaluate the rules on the server after sanitization, and SHALL apply the same rules to create, update, batch publish, import, and scheduled publishing. Drafts SHALL NOT be subject to the check.

#### Scenario: Missing required content
- **WHEN** a post with a blank title, an invalid slug, or a case without an industry is published
- **THEN** the request SHALL be rejected with a reason naming each field

#### Scenario: Nothing left to display
- **WHEN** the sanitized content contains no text and no image
- **THEN** publishing SHALL be rejected with an explanation

#### Scenario: Placeholder remains
- **WHEN** the title, excerpt, or visible content contains `【待補】`
- **THEN** publishing SHALL be rejected with an explanation

#### Scenario: Batch publish with mixed results
- **WHEN** an admin batch publishes several posts and only some are ready
- **THEN** the ready posts SHALL be published
- **AND** the reason SHALL be reported for each post that was not

#### Scenario: Imported post is not ready
- **WHEN** an imported post is marked as published or scheduled and is not ready
- **THEN** that post SHALL NOT be imported and SHALL be reported as an error with its reasons
- **AND** the other posts SHALL still be imported

#### Scenario: Scheduled post is not ready
- **WHEN** the scheduled time arrives and the post is not ready
- **THEN** it SHALL remain unpublished and the reason SHALL be shown in the admin

### Requirement: Available Slug Suggestion
The system SHALL derive a slug from the title of a new post and SHALL suggest one that is not used by any post, including removed posts, or by a former slug.

#### Scenario: Title already used
- **WHEN** the derived slug is already in use
- **THEN** the suggestion SHALL append the lowest available numeric suffix starting at `-2`

#### Scenario: Stylized characters
- **WHEN** the title contains compatibility characters such as mathematical digits
- **THEN** the slug SHALL use their normalized form

#### Scenario: Manually edited or saved slug
- **WHEN** the admin has edited the slug or the post has already been saved
- **THEN** changing the title SHALL NOT change the slug

#### Scenario: Manual slug cleared before the first save
- **WHEN** the admin clears a manually entered slug on a post that has never been saved
- **THEN** changing the title SHALL suggest a slug again

#### Scenario: Saved before the suggestion arrives
- **WHEN** the admin saves while a suggestion is pending
- **THEN** the save SHALL wait for the suggestion and use it, so that a former slug of another post is not taken over

#### Scenario: Slug taken before saving
- **WHEN** another post takes the suggested slug before the save completes
- **THEN** the save SHALL be rejected with the conflicting post identified
- **AND** the slug SHALL NOT be changed automatically

### Requirement: Slug Characters For New Slugs
The system SHALL trim surrounding whitespace, SHALL reject remaining whitespace and `%` in a new or changed slug, and SHALL continue to accept an existing slug that has not been changed.

#### Scenario: Existing slug unchanged
- **WHEN** a post whose existing slug contains a newly disallowed character is saved without changing the slug
- **THEN** the save SHALL succeed

### Requirement: Unpublished Changes Stay Private
已發布文章與案例的修改 SHALL 先存為未發布的變更，每篇最多一份。發布前 SHALL NOT 出現在公開頁、公開 API、搜尋、RSS、sitemap 或共用快取。

#### Scenario: 修改已發布的文章
- **WHEN** 編輯者修改已發布的文章並儲存
- **THEN** 訪客仍看到原本的標題、摘要、內文、封面與網址
- **AND** 後台標示有未發布的變更、最後編輯者與時間

#### Scenario: 自動儲存
- **WHEN** 編輯者修改已發布的文章後停止輸入
- **THEN** 系統自動存成未發布的變更，前台不變

#### Scenario: 編輯頁的精選設定
- **WHEN** 編輯者開啟已發布文章的編輯頁
- **THEN** 頁面不提供精選勾選，並說明可在列表切換且立即生效
- **AND** 發布變更不改變目前的精選狀態

#### Scenario: 尚未填完
- **WHEN** 未發布的變更不符發布條件
- **THEN** 系統可以儲存，但拒絕發布並指出需要處理的欄位

#### Scenario: 兩人同時編輯
- **GIVEN** 兩人開啟同一篇文章，且其中一人已儲存
- **WHEN** 另一人儲存
- **THEN** 系統不覆蓋對方內容，並保留該使用者的輸入

#### Scenario: 預覽
- **WHEN** 具有 `posts:write` 權限的人預覽
- **THEN** 看到未發布的變更；沒有權限的人看到公開內容

#### Scenario: 刪除引用的圖片
- **WHEN** 管理者刪除只被未發布的變更使用的圖片
- **THEN** 系統擋下並指出使用的文章

### Requirement: Publish Or Discard Unpublished Changes
編輯者 SHALL 能發布或捨棄未發布的變更。發布 SHALL 一次更新所有欄位，並保存發布前的內容作為版本。

#### Scenario: 發布變更
- **WHEN** 編輯者按「發布」且符合條件
- **THEN** 前台更新為新內容，版本紀錄增加一筆，不再有未發布的變更
- **AND** 改過網址時，舊網址轉到新網址

#### Scenario: 公開內容已改變
- **GIVEN** 建立變更後，公開內容已由其他方式更新
- **WHEN** 編輯者發布
- **THEN** 系統先說明會取代較新的內容，確認後才發布

#### Scenario: 網址已被使用
- **WHEN** 變更中的代稱在發布前被其他文章使用
- **THEN** 系統不發布，公開內容與變更都保留

#### Scenario: 捨棄變更
- **WHEN** 編輯者確認捨棄
- **THEN** 編輯畫面回到公開內容，確認前已說明無法復原

#### Scenario: 改回草稿
- **GIVEN** 已發布的文章有未發布的變更
- **WHEN** 編輯者將文章改回草稿
- **THEN** 前台不再顯示該文章，修改中的內容成為草稿內容，原公開內容可由版本紀錄找回

#### Scenario: 變更無法併入
- **GIVEN** 變更缺少標題、摘要或內容，或代稱已被使用、引用的圖片已刪除
- **WHEN** 編輯者將文章改回草稿
- **THEN** 系統不下架該篇並說明原因，公開內容與變更都不變
- **AND** 批次操作時其他文章照常處理

#### Scenario: 匯入會下架有變更的文章
- **GIVEN** 已發布的文章有未發布的變更
- **WHEN** 匯入檔將該文章設為草稿
- **THEN** 系統略過該篇，公開內容與變更都不變，並說明須先發布或捨棄

#### Scenario: 不能排程變更
- **WHEN** 編輯者嘗試為已發布文章的變更設定排程
- **THEN** 系統說明排程只用於首次發布
