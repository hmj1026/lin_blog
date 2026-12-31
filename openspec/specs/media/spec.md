# media Specification

## Purpose
定義媒體庫功能的需求，包括媒體檔案列表瀏覽、刪除，以及可設定的上傳儲存後端（storage backend）。

## Requirements

### Requirement: Media Library List
The system SHALL provide an authorized, paginated media library with upload, search, type filtering, reusable item details, and actions operable without hover.

#### Scenario: View all uploads
- **WHEN** an authorized admin opens the media library
- **THEN** a bounded page of uploads and the total result count SHALL be displayed

#### Scenario: Filter by type
- **WHEN** the admin selects a supported media type
- **THEN** the server SHALL return only matching uploads and preserve the filter in the URL

#### Scenario: Search by name
- **WHEN** the admin searches by original filename
- **THEN** the server SHALL return bounded matching results

#### Scenario: Upload from media library
- **WHEN** an authorized admin uploads a valid file from the media library
- **THEN** the new media item SHALL become available for inspection and reuse

#### Scenario: Upload multiple files at once
- **WHEN** an authorized admin selects several files in the media library
- **THEN** the files SHALL be uploaded one at a time with visible progress
- **AND** a failed file SHALL NOT prevent the remaining files from uploading
- **AND** failed files SHALL be listed with their reasons and be retryable without re-uploading the successful ones

#### Scenario: Batch upload reaches the rate limit
- **WHEN** the server responds with 429 during a batch upload
- **THEN** the system SHALL stop sending files and report every file not yet uploaded as retryable

#### Scenario: A specific type filter is not silently widened to all types
- **GIVEN** a caller requests uploads with a specific type filter (e.g. `type=image/png`)
- **WHEN** the system applies the filter
- **THEN** it SHALL return only files matching that media type (by mime prefix)
- **AND** it SHALL NOT ignore the filter and return uploads of all types

### Requirement: Media Deletion
The system SHALL require an impact-aware confirmation before deleting media and SHALL prevent unsafe deletion of referenced files. Deleted media SHALL keep its stored file and SHALL be restorable from a deleted-media view.

#### Scenario: Delete unreferenced file
- **WHEN** an authorized admin confirms deletion of an unreferenced media item
- **THEN** the item SHALL leave the active media library and stop being publicly served, while its stored file SHALL be kept
- **AND** the UI SHALL provide a clear result

#### Scenario: Confirm deletion
- **WHEN** an admin initiates media deletion
- **THEN** the confirmation SHALL name the file and summarize known references

#### Scenario: Referenced media cannot be deleted silently
- **WHEN** a media item is referenced by a structured post or site-setting field
- **THEN** the system SHALL block deletion or require an explicit supported replacement workflow

#### Scenario: Restore deleted media
- **GIVEN** a deleted media item whose stored file still exists
- **WHEN** an authorized admin restores it
- **THEN** the item SHALL reappear in the media library and its original URL SHALL work again

#### Scenario: Stored file is missing
- **WHEN** an admin restores a media item whose stored file no longer exists
- **THEN** the system SHALL refuse and explain that the file is missing

#### Scenario: Structured reference blocks deletion
- **GIVEN** a file is still referenced by a high-certainty structured reference (e.g. an active post cover image)
- **WHEN** an admin attempts to delete it
- **THEN** the system SHALL block deletion and explain which structured reference still uses the file

#### Scenario: Manual-review candidate offers a confirm-and-delete override
- **GIVEN** the only references reported for a file are low-certainty manual-review candidates (e.g. a substring match in raw HTML)
- **WHEN** an admin attempts to delete it
- **THEN** the confirmation dialog SHALL surface those candidates for review
- **AND** the admin SHALL be able to confirm and delete the file, rather than being permanently blocked

### Requirement: Configurable Upload Storage Backend
The system SHALL support switching the upload storage backend via environment configuration, without changing the upload/read API contracts.

#### Scenario: Use local storage in development
- **GIVEN** `STORAGE_PROVIDER=local`
- **WHEN** an admin uploads an image
- **THEN** the file SHALL be persisted to local disk storage
- **AND** the image SHALL be readable via `/api/files/<id>`

#### Scenario: Use S3-compatible storage in production
- **GIVEN** `STORAGE_PROVIDER` is `s3` or `r2`
- **WHEN** an admin uploads an image
- **THEN** the file SHALL be persisted to the configured bucket
- **AND** the image SHALL be readable via `/api/files/<id>`

#### Scenario: Use Google Cloud Storage in production
- **GIVEN** `STORAGE_PROVIDER=gcs`
- **WHEN** an admin uploads an image
- **THEN** the file SHALL be persisted to the configured GCS bucket
- **AND** the image SHALL be readable via `/api/files/<id>`

### Requirement: Media Descriptions
系統 SHALL 允許具有上傳權限的人為每張圖片填寫替代文字與圖片說明，並能以檔名或替代文字搜尋。

#### Scenario: 編輯替代文字
- **WHEN** 編輯者在媒體庫儲存替代文字
- **THEN** 之後選用該圖片時會帶入新文字
- **AND** 已使用該圖片的頁面不受影響

#### Scenario: 找出尚未填寫的圖片
- **WHEN** 編輯者篩選沒有替代文字的圖片
- **THEN** 媒體庫只列出這些圖片

### Requirement: Shared Media Picker
所有後台圖片欄位 SHALL 使用同一個媒體選擇器，可搜尋既有圖片或上傳新圖片後直接選用。

#### Scenario: 選用既有圖片
- **WHEN** 編輯者在任一圖片欄位選用媒體庫的圖片
- **THEN** 欄位帶入圖片與替代文字，且替代文字可以改寫

#### Scenario: 取消選擇
- **WHEN** 編輯者按 Esc 或取消
- **THEN** 欄位維持原值，焦點回到開啟選擇器的按鈕

#### Scenario: 圖片已被刪除
- **WHEN** 編輯者儲存時，選用的圖片已被刪除
- **THEN** 系統拒絕儲存、保留其他輸入，並提示重新選圖

#### Scenario: 沒有上傳權限
- **WHEN** 使用者沒有上傳權限
- **THEN** 系統不提供選擇器，也拒絕讀取媒體清單

### Requirement: Image Size Guidance
裁切工具 SHALL 提供 1:1、1600×920、4:3、16:9、1200×630、4:5、原始比例與自由比例，且圖片欄位 SHALL 標示該用途的建議尺寸。

#### Scenario: 為固定用途選圖
- **WHEN** 管理者在有建議尺寸的欄位上傳或裁切圖片
- **THEN** 畫面顯示建議尺寸，裁切預選對應比例，仍可改選其他比例

#### Scenario: 圖片小於建議尺寸
- **WHEN** 選用的圖片小於建議尺寸
- **THEN** 系統說明目前尺寸與建議尺寸，由管理者決定是否使用

### Requirement: Responsive Image Sizes
系統 SHALL 為上傳的點陣圖片提供 480、960、1600 寬的 WebP，前台依顯示寬度選擇，且 SHALL NOT 放大原圖。

#### Scenario: 手機瀏覽
- **WHEN** 訪客以 375px 寬的裝置開啟含上傳圖片的公開頁
- **THEN** 瀏覽器可選用較小的圖片，不需下載原圖

#### Scenario: 既有圖片
- **WHEN** 訪客第一次請求既有圖片的某個寬度
- **THEN** 系統產生並保存該尺寸，後續請求直接提供

#### Scenario: 不接受的寬度
- **WHEN** 請求帶有清單以外的寬度
- **THEN** 系統拒絕且不產生檔案

#### Scenario: 轉檔失敗
- **WHEN** 圖片無法轉檔
- **THEN** 系統提供原圖並記錄錯誤

#### Scenario: 圖片過大或為動畫
- **WHEN** 圖片超過可安全轉檔的大小，或是動畫
- **THEN** 系統提供原圖，且不重複嘗試轉檔

#### Scenario: 已刪除或不公開的圖片
- **WHEN** 請求已刪除或不公開圖片的任一尺寸
- **THEN** 系統以和原圖相同的規則拒絕

### Requirement: Editor Image Width On Public Pages
公開頁 SHALL 套用編輯者在編輯器設定的圖片寬度，且圖片 SHALL NOT 超出內容寬度。

#### Scenario: 縮小的圖片
- **WHEN** 編輯者把圖片縮小為 400px 並發布
- **THEN** 電腦版以 400px 顯示，窄螢幕縮到內容寬度並維持比例
