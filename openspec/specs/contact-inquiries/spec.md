# contact-inquiries Specification

## Purpose

讓訪客透過單一入口提出合作聯絡，讓授權的管理者集中處理，並限制個資的用途、可見範圍與保存期限；通知信失敗或未設定時，收件不受影響。

## Requirements

### Requirement: Submit Contact Inquiry
合作聯絡表單 SHALL 要求稱呼、有效的 Email、啟用中的邀約類型、內容，以及對聯絡資料處理的同意，並在資料保存後才告知送出成功。

#### Scenario: 成功送出
- **WHEN** 訪客填妥所有欄位、同意並通過人機驗證
- **THEN** 系統保存內容、收件時間與同意聲明版本，並顯示後台設定的成功訊息

#### Scenario: 欄位有誤
- **WHEN** 訪客漏填欄位、Email 格式錯誤、內容過長或未同意
- **THEN** 系統不保存，並在對應欄位說明原因
- **AND** 其他已填內容保留

#### Scenario: 伺服器錯誤
- **WHEN** 系統無法保存
- **THEN** 訪客看到可重試的錯誤說明，已填內容保留，且不會顯示成功

#### Scenario: 重複送出
- **WHEN** 同一次填寫因連按或重試而送出多次
- **THEN** 系統只保存一筆，也只通知一次

#### Scenario: 從連結預選類型
- **WHEN** 訪客從 `/contact?type=<參數>` 開啟頁面
- **THEN** 表單預選該類型並顯示對應的填寫提示；類型無效或已停用時不預選
- **AND** 舊參數 `cooperation` 等同接案合作

### Requirement: Contact Form Abuse Protection
系統 SHALL 在伺服器端驗證人機驗證結果並限制送出頻率。驗證服務無法使用時 SHALL NOT 接受送出。

#### Scenario: 送出過於頻繁
- **WHEN** 同一來源超過頻率限制
- **THEN** 系統拒絕、不保存，並告知稍後再試

#### Scenario: 驗證失敗
- **WHEN** 人機驗證無效、過期或無法完成
- **THEN** 系統拒絕，並提示重新驗證或改用其他聯絡方式

### Requirement: Contact Form Availability
管理者 SHALL 能以獨立開關啟用或停用表單，預設停用。停用時 `/contact` SHALL 顯示既有的 Email 與社群連結。

#### Scenario: 關閉表單
- **WHEN** 管理者關閉表單
- **THEN** 訪客看到原有聯絡方式，直接呼叫送出功能也會被拒絕
- **AND** 已收到的資料仍可在後台處理

#### Scenario: 條件不足
- **WHEN** 開關已開啟，但沒有啟用中的邀約類型或缺少人機驗證設定
- **THEN** 訪客看到既有聯絡方式，後台說明表單未顯示的原因

### Requirement: Inquiry Type Management
具有 `settings:manage` 權限的管理者 SHALL 能新增、改名、排序、啟用、停用、刪除與還原邀約類型，並設定不重複的網址參數與填寫提示。系統 SHALL 預設提供接案合作、講課邀約、日常體驗合作。

#### Scenario: 類型改名或刪除
- **GIVEN** 某類型已有聯絡資料
- **WHEN** 管理者改名、停用或刪除該類型
- **THEN** 舊資料仍顯示送出當時的名稱
- **AND** 表單不再提供已停用或已刪除的類型

### Requirement: Authorized Inquiry Handling
系統 SHALL 只允許具有 `inquiries:manage` 權限的人檢視與處理聯絡資料，該權限預設只授予管理者。處理狀態 SHALL 包含未讀、處理中、已回覆、不合作與封存，並可填寫內部備註。

#### Scenario: 處理聯絡
- **WHEN** 授權的管理者開啟並處理一筆聯絡
- **THEN** 可更新狀態與內部備註、依狀態與類型篩選，並可改回先前狀態
- **AND** 只開啟內容不會改變狀態，管理者可明確標記為處理中
- **AND** 儲存後清單、篩選結果與未讀數一致，並留下稽核紀錄

#### Scenario: 檢視詳情
- **WHEN** 授權的管理者開啟一筆聯絡
- **THEN** 可看到聯絡識別碼、稱呼、完整 Email、邀約類型、完整內容、收件時間、狀態與內部備註

#### Scenario: 清單遮蔽 Email
- **WHEN** 授權的管理者檢視聯絡清單
- **THEN** 清單與其資料回應只含遮蔽後的 Email

#### Scenario: 寄送 Email
- **WHEN** 管理者在詳情選擇「寄送 Email」
- **THEN** 系統以該筆聯絡的 Email 開啟寄信程式，且不自動改變處理狀態

#### Scenario: 沒有權限
- **WHEN** 只有編輯權限的使用者開啟聯絡資料頁或呼叫相關 API
- **THEN** 系統拒絕，且不透露任何聯絡內容

#### Scenario: 刪除與還原
- **WHEN** 授權的管理者刪除一筆聯絡
- **THEN** 該筆移入已刪除清單，期限前可以還原
- **AND** 確認畫面顯示最後可還原日期，以及逾期後永久清除

#### Scenario: 刪除封存的資料
- **WHEN** 管理者嘗試刪除封存的聯絡
- **THEN** 系統拒絕，並提示先解除封存

#### Scenario: 升級前已結案的資料
- **GIVEN** 升級前有已結案的聯絡
- **WHEN** 升級完成
- **THEN** 這些資料顯示為封存，備註與清除日期不變

### Requirement: Inquiry Export
同時具有 `inquiries:manage` 與 `exports:download` 權限的人 SHALL 能依目前篩選條件匯出聯絡資料 CSV，並留下稽核紀錄。

#### Scenario: 匯出
- **WHEN** 管理者確認匯出
- **THEN** 檔案只含符合條件、未到期且未刪除的資料
- **AND** 稽核紀錄記載操作者、時間、篩選條件與筆數，不含聯絡者個資

#### Scenario: 匯出前提醒
- **WHEN** 管理者準備匯出
- **THEN** 畫面說明檔案含個資、下載後無法收回，且不會在 180 天後自動清除

#### Scenario: 內容可能被當成公式
- **WHEN** 訪客填寫的內容以試算表公式字元開頭
- **THEN** 匯出檔以純文字呈現，不會被當成公式執行

#### Scenario: 缺少匯出權限
- **WHEN** 沒有匯出權限的人嘗試匯出
- **THEN** 系統拒絕，且不輸出任何資料

### Requirement: Inquiry Retention And Disclosure
系統 SHALL 在收件滿 180 天後永久清除聯絡資料，封存、刪除或還原 SHALL NOT 延長期限。後台 SHALL 持續提醒清除日期與無法復原。

#### Scenario: 列表提醒
- **WHEN** 管理者開啟聯絡資料頁
- **THEN** 頁面說明 180 天後永久清除且無法復原，每筆顯示清除日期
- **AND** 14 天內到期且仍為未讀或處理中的資料有文字標示

#### Scenario: 到期清除
- **WHEN** 聯絡資料到期
- **THEN** 該筆資料不再可檢視或還原，並由維護工作永久刪除，包含封存、已刪除清單中的資料與內部備註

#### Scenario: 訪客可得知保存方式
- **WHEN** 訪客填寫表單或閱讀隱私權說明
- **THEN** 可看到收集欄位、用途、處理者、保存期限與聯絡方式
- **AND** 聯絡同意與 Newsletter 同意分開

### Requirement: Inquiry Notification
管理者 SHALL 能以獨立開關啟用新聯絡通知，寄到不公開的管理通知信箱。通知 SHALL NOT 包含訪客的稱呼、Email 或內容，也 SHALL NOT 影響電子報寄信設定。

#### Scenario: 收到新聯絡
- **GIVEN** 通知已啟用且寄信設定齊全
- **WHEN** 新聯絡保存成功
- **THEN** 系統寄出只含邀約類型、收件時間與後台連結的通知

#### Scenario: 未設定通知信箱
- **WHEN** 管理通知信箱留空
- **THEN** 系統不寄通知，也不改寄到公開的聯絡 Email，後台顯示通知未啟用的原因

#### Scenario: 信箱不公開
- **WHEN** 訪客讀取公開頁或公開 API
- **THEN** 回應不含管理通知信箱

#### Scenario: 通知失敗
- **WHEN** 通知寄送失敗
- **THEN** 訪客仍看到送出成功，聯絡資料保留
- **AND** 後台顯示通知失敗並可重寄，重寄前提醒信件無法收回且可能重複

### Requirement: Inquiry Privacy In Logs
系統 SHALL NOT 在日誌、稽核紀錄或變更紀錄中保存聯絡者的稱呼、Email、內容、內部備註或來源 IP。

#### Scenario: 追查問題
- **WHEN** 送出、通知或刪除產生紀錄
- **THEN** 紀錄只含聯絡識別碼、結果代碼與時間等非個資內容

### Requirement: Inquiry Fields By Type
合作表單 SHALL 依合作類型顯示一組內建的選填欄位，並保留稱呼、Email、說明與同意為必填。

| 欄位組 | 欄位 |
|---|---|
| 接案 | 想詢問的服務、每月行銷預算 |
| 講課 | 講題方向、預計日期與人數 |
| 體驗 | 體驗類型、希望的合作形式 |

#### Scenario: 切換類型
- **WHEN** 訪客填寫後改選另一種合作類型
- **THEN** 表單顯示新類型的欄位，已填的稱呼、Email 與說明保留
- **AND** 送出的資料不含前一種類型的欄位

#### Scenario: 無效的選項
- **WHEN** 送出的選項不在該類型的清單中
- **THEN** 系統拒絕並指出欄位，已填內容保留

#### Scenario: 後台與匯出
- **WHEN** 有權限的管理者查看或匯出聯絡紀錄
- **THEN** 可看到該類型欄位的中文名稱與內容，匯出內容不會被試算表當成公式

#### Scenario: 保存期限
- **WHEN** 聯絡紀錄到期清除
- **THEN** 類型欄位一併刪除

### Requirement: Inquiry From A Service
從服務項目頁提出的詢問 SHALL 自動選好接案類型與該服務，並保存送出當時的服務名稱。

#### Scenario: 調整服務順序後詢問
- **GIVEN** 管理者調整過服務順序
- **WHEN** 訪客按某項服務的「詢問這項服務」
- **THEN** 表單選取的是同一項服務

#### Scenario: 服務已下架
- **WHEN** 訪客從舊連結開啟已下架的服務
- **THEN** 表單改選「還不確定」並說明該服務目前未提供

#### Scenario: 填寫期間服務下架
- **WHEN** 訪客送出時所選服務已下架
- **THEN** 系統不保存，提示重新選擇，其他內容保留

#### Scenario: 服務改名
- **GIVEN** 聯絡紀錄已保存
- **WHEN** 管理者修改服務名稱
- **THEN** 既有紀錄仍顯示送出當時的名稱
