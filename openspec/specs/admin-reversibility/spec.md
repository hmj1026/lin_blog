# admin-reversibility Specification

## Purpose

讓後台操作人員能檢視、還原與撤銷自己的變更，並在資料會永久消失或動作無法收回之前得到清楚提醒，避免資料遺失。

## Requirements

### Requirement: Admin Changes Keep Previous Content
系統 SHALL 在覆寫首頁設定、站點設定、關於我、合作邀約、分類、標籤、角色（含權限）與使用者資料前，保留變更前的內容、操作者與時間。無法保留時 SHALL NOT 套用變更。

#### Scenario: 儲存後可看到舊內容
- **WHEN** 管理者修改首頁設定並儲存
- **THEN** 變更紀錄出現一筆儲存前的內容，並顯示操作者與時間

#### Scenario: 保留失敗時不覆寫
- **WHEN** 系統無法寫入變更紀錄
- **THEN** 儲存失敗，原內容維持不變，並告知管理者

#### Scenario: 沒有變化不佔用紀錄
- **WHEN** 管理者未修改任何內容就儲存
- **THEN** 系統不新增變更紀錄

### Requirement: Revision Retention Limit
系統 SHALL 為每個項目保留最近 50 筆變更紀錄，並在變更紀錄畫面說明較舊的紀錄會永久移除。

#### Scenario: 超過上限
- **GIVEN** 某個項目已有 50 筆變更紀錄
- **WHEN** 管理者再次儲存該項目
- **THEN** 最舊的一筆被移除，其他項目的紀錄不受影響

### Requirement: Restore Is Itself Reversible
系統 SHALL 允許具有該項目管理權限的人還原任一筆變更紀錄，並在還原前保留目前內容。有草稿流程的頁面 SHALL 先還原到草稿，發布後才公開。

#### Scenario: 還原後反悔
- **GIVEN** 管理者已把首頁設定還原成舊內容並發布
- **WHEN** 管理者再還原到「還原前」的那一筆並發布
- **THEN** 首頁設定回到還原前的內容

#### Scenario: 還原內容不再有效
- **WHEN** 要還原的內容引用已刪除的媒體，或違反目前的驗證規則
- **THEN** 系統拒絕公開該內容、不改變目前公開內容，並說明要先處理的項目

#### Scenario: 沒有權限
- **WHEN** 使用者不具有該項目的管理權限或頁面草稿權限
- **THEN** 系統拒絕檢視與還原其變更紀錄

#### Scenario: 已有未發布的草稿
- **GIVEN** 頁面有未發布的草稿
- **WHEN** 使用者還原舊版本
- **THEN** 系統先說明現有草稿會被取代，確認後才還原到草稿，前台不變

### Requirement: Revisions Exclude Secrets
變更紀錄 SHALL NOT 保存或顯示密碼、密碼雜湊、權杖或其他憑證，也 SHALL NOT 出現在公開頁或公開 API。

#### Scenario: 重設密碼
- **WHEN** 管理者重設使用者密碼
- **THEN** 變更紀錄不含新舊密碼或其雜湊
- **AND** 還原該使用者的資料不會改變密碼

### Requirement: Merges Can Be Undone
系統 SHALL 允許撤銷分類或標籤的合併：還原來源項目，並把當時移動的文章搬回來源。合併後曾人工調整分類或標籤的文章 SHALL 保持現狀。

#### Scenario: 撤銷合併
- **GIVEN** 管理者把分類甲合併到分類乙，之後沒有調整相關文章
- **WHEN** 管理者撤銷該次合併
- **THEN** 分類甲恢復，文章回到合併前的分類

#### Scenario: 合併後調整過的文章
- **GIVEN** 合併後有一篇文章被人工改過分類
- **WHEN** 管理者撤銷該次合併
- **THEN** 該篇文章維持目前分類，其餘文章搬回
- **AND** 系統告知略過的篇數

#### Scenario: 目標已不存在
- **GIVEN** 合併目標之後又被刪除或合併到其他項目
- **WHEN** 管理者撤銷較早的合併
- **THEN** 系統拒絕，並提示先還原目標或撤銷較晚的合併

### Requirement: Deleted Users And Roles Can Be Restored
系統 SHALL 提供已刪除使用者與角色的清單與還原，並 SHALL 留下稽核紀錄。

#### Scenario: 還原使用者
- **GIVEN** 使用者已停用，且其角色仍有效
- **WHEN** 具有 `users:manage` 權限的管理者還原該使用者
- **THEN** 使用者可再次登入，角色不變

#### Scenario: 角色已刪除
- **WHEN** 管理者還原的使用者所屬角色已刪除
- **THEN** 系統拒絕還原，並提示先還原角色

### Requirement: Irreversible Outcomes Are Disclosed Before Action
系統 SHALL 在會造成資料永久消失或無法收回的操作確認前，說明後果、影響範圍與期限，並在保存期有限的資料頁面持續顯示清除規則。期限 SHALL 來自實際生效的設定。

#### Scenario: 無法收回的動作
- **WHEN** 管理者準備寄出 Email、啟動補寄，或重設密碼
- **THEN** 確認畫面說明「寄出後無法收回」或「舊密碼無法復原，只能再次重設」
- **AND** 管理者明確確認後才執行

#### Scenario: 有保存期限的資料
- **WHEN** 管理者開啟訂閱者名單或活動紀錄
- **THEN** 頁面顯示哪些資料會在多久後永久清除，以及清除後無法復原

#### Scenario: 縮短保存期限
- **WHEN** 管理者修改保存天數
- **THEN** 確認畫面說明新期限適用的資料，以及到期後會永久清除

#### Scenario: 可還原的操作
- **WHEN** 管理者執行軟刪除、合併或還原
- **THEN** 確認畫面說明可在何處復原，不使用永久刪除的警語

#### Scenario: 不只依賴顏色
- **WHEN** 顯示不可逆提醒
- **THEN** 提醒以文字表達，且輔助科技可讀取
