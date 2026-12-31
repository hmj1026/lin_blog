# staging-environment Specification

## Purpose

讓站長與開發者在不影響正式站、不暴露個資的情況下，以接近正式的資料驗收新版本。

## Requirements

### Requirement: Isolated Staging Environment
測試環境 SHALL 使用與正式站分開的應用程式、資料庫、檔案與密鑰，且 SHALL 限制可使用的記憶體。

#### Scenario: 在測試環境修改內容
- **WHEN** 測試者在測試環境新增、修改或刪除內容
- **THEN** 正式站的資料與圖片都不變

#### Scenario: 主機資源不足
- **WHEN** 可用記憶體或磁碟低於門檻
- **THEN** 測試環境拒絕啟動並說明原因，正式站持續運作

### Requirement: Staging Data Contains No Personal Data
從正式站複製資料時，系統 SHALL 在應用程式啟動前清除訂閱者、合作聯絡、瀏覽紀錄、活動紀錄與後台帳號。

#### Scenario: 複製正式資料
- **WHEN** 執行資料複製
- **THEN** 測試環境只保留內容、設定與圖片，並只有一個新的測試管理者

#### Scenario: 清除失敗
- **WHEN** 任一類個資未清除乾淨
- **THEN** 應用程式不啟動，並指出失敗的項目

### Requirement: Staging Is Private And Silent
測試環境 SHALL 要求密碼、禁止搜尋引擎收錄，且 SHALL NOT 寄信或送出追蹤資料。

#### Scenario: 訪客開啟測試網址
- **WHEN** 沒有密碼的人開啟任何測試網址
- **THEN** 伺服器拒絕，回應帶有禁止收錄的標頭

#### Scenario: 瀏覽測試站
- **WHEN** 測試者以瀏覽器開啟測試站頁面
- **THEN** 不會載入 GA4、GTM 或 Pixel，正式站的流量報表不增加

#### Scenario: 觸發寄信
- **WHEN** 測試者送出訂閱或合作邀約
- **THEN** 系統保存資料但不寄信
