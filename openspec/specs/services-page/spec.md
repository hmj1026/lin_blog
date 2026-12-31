# services-page Specification

## Purpose

定義服務項目頁的內容、公開條件與後台編輯，讓讀者從困擾找到對應的服務並提出詢問。

## Requirements

### Requirement: Public Services Page
系統 SHALL 在 `/services` 依序顯示客戶困擾、服務項目、一則案例與合作流程，主要內容由伺服器輸出。

#### Scenario: 從困擾找到服務
- **WHEN** 訪客點選一個困擾
- **THEN** 頁面移到對應的服務，停用 JavaScript 時同樣有效

#### Scenario: 尚未公開
- **WHEN** 服務項目頁未公開
- **THEN** `/services` 回傳 404，不出現在導覽與 sitemap，公開回應不含草稿內容

#### Scenario: 案例無法顯示
- **WHEN** 沒有指定案例，或該案例未公開
- **THEN** 頁面不顯示案例區塊，也沒有空白

### Requirement: Service Identity
每項服務 SHALL 有固定且不重複使用的 ID；困擾與詢問連結 SHALL 以 ID 對應服務。

#### Scenario: 調整順序
- **WHEN** 管理者調整服務順序並發布
- **THEN** 困擾與「詢問這項服務」仍指向原本的服務

#### Scenario: 下架服務
- **WHEN** 管理者下架一項服務並發布
- **THEN** 公開頁不再顯示該服務，資料保留並可重新上架

### Requirement: Services Editing And Publishing
管理者 SHALL 能新增、修改、排序與下架服務，並編輯困擾與流程；修改 SHALL 先存成草稿，發布後才公開。

#### Scenario: 困擾指向已下架的服務
- **WHEN** 管理者發布時，有困擾指向已下架或不存在的服務
- **THEN** 系統拒絕發布並移到該欄位

#### Scenario: 沒有可顯示的服務
- **WHEN** 所有服務都已下架
- **THEN** 系統拒絕公開服務項目頁

#### Scenario: 初始內容
- **WHEN** 系統第一次建立服務項目
- **THEN** 五項服務存在草稿中，訪客看不到

### Requirement: Services Navigation Switch
全站導覽 SHALL 可顯示「服務項目」，預設關閉；頁面未公開時 SHALL NOT 顯示連結。

#### Scenario: 升級前的首頁草稿
- **GIVEN** 首頁草稿在升級前建立
- **WHEN** 管理者開啟並發布
- **THEN** 草稿可正常發布，「服務項目」為關閉
