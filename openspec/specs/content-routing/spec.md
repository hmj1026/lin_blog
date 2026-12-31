# content-routing Specification

## Purpose

讓文章、案例、分類與標籤改名後的舊連結繼續有效，並提供生活文章專屬的總覽網址，同時避免轉址洩漏未公開內容。

## Requirements

### Requirement: Renamed Content Keeps Old Links Working
文章、實戰案例、分類或標籤的代稱變更後，系統 SHALL 以單次 301 將舊網址轉到該項目目前的網址。

#### Scenario: 變更代稱
- **GIVEN** 一篇已發布文章的代稱由甲改為乙
- **WHEN** 訪客開啟甲的網址
- **THEN** 系統以 301 轉到乙的網址

#### Scenario: 連續變更
- **GIVEN** 代稱先由甲改為乙，再改為丙
- **WHEN** 訪客開啟甲或乙的網址
- **THEN** 系統都直接轉到丙，不經過中間網址

#### Scenario: 改回原代稱
- **GIVEN** 代稱由甲改為乙後又改回甲
- **WHEN** 先前造訪過甲的訪客再次開啟甲
- **THEN** 頁面正常顯示，不發生循環轉址

#### Scenario: 舊代稱被新內容使用
- **WHEN** 新內容使用某個舊代稱
- **THEN** 該網址屬於新內容，不再轉址

#### Scenario: 目的內容未公開
- **WHEN** 舊網址對應的內容是草稿、排程中、已刪除或隱藏的分類
- **THEN** 系統回應 404，且不透露目前代稱

### Requirement: Slug Change Is Explained Before Saving
系統 SHALL 在儲存代稱變更前顯示新舊網址，並說明舊網址會自動轉址。

#### Scenario: 修改分類代稱
- **WHEN** 管理者修改分類代稱並準備儲存
- **THEN** 畫面顯示變更前後的網址與受影響的文章數，確認後才儲存

### Requirement: Life Listing
系統 SHALL 在 `/life` 列出已公開的生活文章，並在 `/life/<分類>` 列出單一生活分類的文章。文章內頁網址不變。

#### Scenario: 瀏覽生活文章
- **WHEN** 訪客開啟 `/life` 或選擇其中一個生活分類
- **THEN** 頁面只列出符合的生活文章，並標示目前分類
- **AND** 首頁生活靈感的「更多」預設連到 `/life`

#### Scenario: 沒有生活文章
- **WHEN** 沒有任何已公開的生活文章
- **THEN** `/life` 回應 200 並說明內容整理中，要求搜尋引擎不要收錄
- **AND** sitemap 不列出 `/life`

#### Scenario: 不是生活分類
- **WHEN** 網址中的分類不存在、已隱藏或屬於專業用途
- **THEN** 系統回應 404

#### Scenario: 生活分類的其他網址
- **WHEN** 訪客以 `/category/<分類>` 或 `/blog?category=<分類>` 開啟生活分類
- **THEN** 系統以 301 轉到 `/life/<分類>`

### Requirement: Canonical URL On Posts And Cases
Every public post and case page SHALL declare a canonical URL built from its current slug and content type.

#### Scenario: Opened with tracking parameters
- **WHEN** a post is opened with query parameters such as `utm_source`
- **THEN** the canonical URL SHALL exclude them

### Requirement: Canonical URL On Fixed Pages
首頁、`/about` 與 `/contact` SHALL 輸出不含查詢參數的標準網址。

#### Scenario: 帶參數開啟
- **WHEN** 訪客以 `/contact?type=project` 或帶追蹤參數的網址開啟
- **THEN** 標準網址指向不含參數的同一頁
