# content-pipeline Specification

## Purpose
定義文章與 About 內容從儲存消毒到渲染準備的單一管線，統一內容模式判斷、渲染策略、目錄產生與嚴格模式的安全再消毒。
## Requirements
### Requirement: Single Module Owns Content Mode Decisions
使用者 HTML 內容的模式判斷（依 `allowRawHtml` 選擇 sanitizer 與渲染策略）SHALL 只存在於 `web/src/lib/content-pipeline/` module 內。存檔端 SHALL 透過 `sanitizeContentByMode(html, mode)` 消毒；posts 與 site-settings（About）MUST 共用同一實作，不得各自複製判斷。

#### Scenario: Posts and About share the save-time sanitizer selection
- **WHEN** posts use case 或 site-settings `updateAboutContent` 儲存內容
- **THEN** 兩者呼叫 content-pipeline 匯出的同一個 `sanitizeContentByMode`，`mode=true` 走寬鬆 sanitizer、`mode=false` 走嚴格 sanitizer

#### Scenario: No mode branching outside the pipeline
- **WHEN** 檢視 `app/` 頁面與 modules 的存檔路徑
- **THEN** 除 content-pipeline module 內部外，不存在依 `allowRawHtml` 選擇 sanitize/prepare 函式的條件分支

### Requirement: Render Preparation Returns A Strategy
content-pipeline SHALL 提供 `prepareForRender(html, mode)`，回傳 `{ html, tocItems, strategy }`，其中 `strategy` 為 `"iframe"`（raw 模式）或 `"inline"`（一般模式）。渲染頁面 MUST 僅依 `strategy` 決定渲染方式，不得自行讀取模式旗標選擇處理函式。

#### Scenario: Raw mode yields iframe strategy
- **WHEN** 以 `mode=true` 呼叫 `prepareForRender`
- **THEN** 回傳 `strategy === "iframe"`，且 html 保留 class/style/`<style>`（沿用既有 raw 處理：標題 ID、圖片路徑重寫、head 樣式回收）

#### Scenario: Normal mode yields inline strategy
- **WHEN** 以 `mode=false` 呼叫 `prepareForRender`
- **THEN** 回傳 `strategy === "inline"`，且 html 已經嚴格 allowlist 消毒、含標題 ID 與重寫後的圖片路徑

### Requirement: Strict Re-Sanitization On Inline Render
`prepareForRender` 在 `mode=false` 時 SHALL 以嚴格 allowlist sanitizer（`sanitizePostHtml`）重新消毒內容，取代先前的正則式移除。此防線 MUST 使旗標與已存內容去同步時（寬鬆消毒過的內容以 `mode=false` 渲染）輸出仍安全。

嚴格 allowlist 的 `style` 屬性 MUST 只保留 `p`、`h2`、`h3` 的 `text-align`，值限 `left`、`center`、`right`；其他宣告、`!important` 與其他標籤的 `style` MUST 移除。兩種模式的 `ol` 都只保留整數的 `start`。清理規則更新時，已存內容再清理一次 MUST 維持屬性順序與格式，除非內容含新規則要移除的項目。連結除既有協定外允許 `mailto:` 與 `tel:`（含控制字元時移除網址），圖片不適用；原始 HTML 模式的連結同樣允許這兩種協定。允許的標籤、屬性、協定與對齊 SHALL 由視覺編輯器、sanitizer 與儲存前的偵測共用同一份定義。

#### Scenario: Email and phone links survive in both modes
- **WHEN** 內容含 `mailto:` 或 `tel:` 連結，以一般模式或原始 HTML 模式儲存並渲染
- **THEN** 連結保留且可開啟；`javascript:`、`vbscript:` 等其他協定的網址移除

#### Scenario: Ordered list start number survives in both modes
- **WHEN** 一般模式或原始 HTML 模式的內容含 `<ol start="3">`
- **THEN** 前台清單由 3 開始編號；非整數的 `start` 移除

#### Scenario: Desynced raw content renders safely inline
- **WHEN** 內容曾以 raw 模式儲存（含 `<style>` 區塊、`style=`/`class` 屬性、`<div>` 結構），之後以 `mode=false` 呼叫 `prepareForRender`
- **THEN** 輸出 html 不含 `<style>` 區塊、允許的對齊以外的 `style=` 屬性與任何事件屬性，且 `strategy === "inline"`

#### Scenario: Divider and alignment survive strict sanitization
- **WHEN** 內容含 `<hr>` 與 `<p style="text-align: center">`，以一般模式儲存並渲染
- **THEN** 分隔線與置中保留；`hr` 的屬性全部移除

#### Scenario: Legitimate strict-mode content is unaffected
- **WHEN** 內容僅含嚴格 allowlist 內的標籤與屬性（p、h2/h3、a[href]、img[src] 等），以 `mode=false` 呼叫 `prepareForRender`
- **THEN** 輸出保留全部內容，行為與既有 `prepareContent` 對合法內容的輸出一致
