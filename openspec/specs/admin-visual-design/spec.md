# admin-visual-design Specification

## Purpose

讓所有後台頁面使用一致、可讀且可操作的介面，涵蓋配色、字級、手機版與未儲存提醒，並確保每個操作項目都有明確結果。

## Requirements

### Requirement: Consistent Admin Appearance
所有後台頁面 SHALL 使用同一組配色、間距、頁首、卡片、表格、表單、按鈕與狀態標籤。後台樣式 SHALL NOT 影響前台。

#### Scenario: 瀏覽不同模組
- **WHEN** 管理者在各後台頁面之間切換
- **THEN** 側欄、工作區底色、頁面標題、主要操作與內容卡片的樣式一致

#### Scenario: 前台不變
- **WHEN** 後台新樣式部署完成
- **THEN** 前台各版型的畫面與部署前相同

### Requirement: Admin Uses Light Appearance
後台 SHALL 固定以淺色顯示，且 SHALL NOT 改變使用者的前台顯示偏好。

#### Scenario: 使用者偏好深色
- **GIVEN** 使用者的系統或前台設定為深色
- **WHEN** 開啟後台再回到前台
- **THEN** 後台與其對話框以淺色顯示，前台仍為深色

### Requirement: Readable And Accessible Admin Interface
後台內文與表單文字 SHALL 至少 14px，輔助文字 SHALL 至少 12px，文字與操作元件的對比 SHALL 符合 WCAG AA。狀態 SHALL NOT 只靠顏色表達。

#### Scenario: 只使用鍵盤
- **WHEN** 管理者只用鍵盤操作後台
- **THEN** 所有操作項目都可到達，並有清楚的焦點樣式
- **AND** 對話框可用 Esc 關閉，關閉後焦點回到原處

#### Scenario: 開關狀態
- **WHEN** 輔助科技讀取開關或切換按鈕
- **THEN** 可得知名稱與目前是否開啟

#### Scenario: 減少動態
- **GIVEN** 使用者偏好減少動態
- **WHEN** 畫面狀態改變
- **THEN** 不播放非必要的動畫

### Requirement: Responsive Admin Workspace
後台 SHALL 在手機、平板與桌機寬度下重新安排導覽、工具列、表格、表單與對話框，主要操作 SHALL NOT 被截斷。

#### Scenario: 手機寬度
- **WHEN** 管理者以 375 像素寬度使用任一後台頁面
- **THEN** 頁面沒有水平捲動；寬表格只在自己的區域內捲動
- **AND** 主要操作的觸控範圍高度至少 44px

### Requirement: Every Control Has An Outcome
每個可操作的後台項目 SHALL 開啟對應畫面或完成明確動作，並回報成功或失敗。尚未提供的功能 SHALL 移除，或停用並說明原因。

#### Scenario: 開啟編輯
- **WHEN** 管理者選擇某個項目的編輯
- **THEN** 系統開啟該類型的編輯畫面並載入既有資料

#### Scenario: 操作失敗
- **WHEN** 儲存因欄位或伺服器錯誤而失敗
- **THEN** 畫面在對應位置說明原因，並保留已輸入內容

#### Scenario: 空資料與無權限
- **WHEN** 清單沒有資料，或使用者沒有權限
- **THEN** 畫面以文字說明狀況，並提供適當的下一步

### Requirement: Unsaved Change Protection
後台編輯表單 SHALL 提供取消，並在有未儲存內容時於離開前提醒。

#### Scenario: 離開未儲存的表單
- **GIVEN** 管理者已修改表單但尚未儲存
- **WHEN** 選擇取消或離開頁面
- **THEN** 系統要求確認；選擇留下時，輸入內容保持不變

### Requirement: Interaction Acceptance Record
專案 SHALL 保存後台互動項目驗收表，涵蓋觸發方式、預期結果、權限、成功、失敗、空資料、鍵盤、手機版與驗收結果。

#### Scenario: 後台新增操作
- **WHEN** 變更新增或修改後台操作項目
- **THEN** 同一變更更新驗收表並記錄實際驗收結果
