# page-drafts Specification

## Purpose

讓編輯者能先準備、自動儲存並預覽首頁與關於我的內容，由管理者決定何時公開，避免未完成的內容直接出現在前台。

## Requirements

### Requirement: Page Drafts Stay Private
首頁設定與關於我 SHALL 各有一份草稿。草稿 SHALL NOT 出現在公開頁、公開 API 或共用快取，直到發布為止。

#### Scenario: 編輯草稿
- **GIVEN** 首頁已有公開內容
- **WHEN** 編輯者修改並儲存草稿
- **THEN** 訪客仍看到原本的首頁
- **AND** 後台標示有未發布的變更與最後編輯者

#### Scenario: 尚未填完
- **WHEN** 草稿仍有必填欄位未填
- **THEN** 系統可以儲存草稿，但拒絕發布並指出需要補上的欄位

#### Scenario: 首頁必填欄位空白
- **GIVEN** 首頁草稿中會顯示的區塊沒有標題，或其他必填欄位空白
- **WHEN** 管理者按「發布」
- **THEN** 系統不發布，展開該區塊並將焦點移到第一個需要補上的欄位

#### Scenario: 捨棄草稿
- **WHEN** 編輯者確認捨棄草稿
- **THEN** 編輯畫面回到目前公開的內容，且確認前已說明捨棄後無法復原

### Requirement: Draft Autosave
系統 SHALL 在停止編輯後自動儲存草稿，並顯示儲存狀態。自動儲存 SHALL NOT 產生版本。

#### Scenario: 儲存失敗
- **WHEN** 自動儲存失敗
- **THEN** 輸入內容保留在畫面上，顯示尚未儲存並可重試
- **AND** 離開頁面前系統會提醒

#### Scenario: 其他人已修改
- **GIVEN** 兩人同時開啟同一份草稿，且其中一人已儲存
- **WHEN** 另一人儲存
- **THEN** 系統不覆蓋對方內容，並讓該使用者選擇載入最新草稿或以自己的內容取代

### Requirement: Draft Preview
編輯畫面 SHALL 顯示草稿的實際頁面，並可切換桌機與手機寬度。

#### Scenario: 調整首頁區塊
- **WHEN** 編輯者變更區塊的順序、開關或文案
- **THEN** 草稿儲存後預覽隨之更新，尚未儲存的輸入不會遺失

#### Scenario: 預覽尚未啟用的版型
- **WHEN** 編輯者選擇另一種使用首頁設定的版型預覽
- **THEN** 預覽以該版型顯示草稿，前台啟用的版型不變

#### Scenario: 沒有權限
- **WHEN** 未登入或沒有草稿權限的人開啟預覽網址
- **THEN** 系統拒絕，且不透露草稿內容

### Requirement: Publish Page Draft
只有具有 `settings:manage` 權限的人 SHALL 能發布草稿。發布 SHALL 保留先前公開的內容作為版本，並立即更新前台。

#### Scenario: 發布
- **WHEN** 管理者發布草稿
- **THEN** 訪客看到新內容，版本紀錄增加一筆，且不再有未發布的變更

#### Scenario: 編輯者嘗試發布
- **WHEN** 只有 `pages:draft` 權限的人嘗試發布
- **THEN** 系統拒絕，草稿與公開內容都不變

#### Scenario: 公開內容已改變
- **GIVEN** 草稿建立後，公開內容已由其他方式更新
- **WHEN** 管理者發布草稿
- **THEN** 系統先說明會取代較新的公開內容，確認後才發布

### Requirement: Page Switches Follow The Homepage Draft
文章總覽是否列入導覽，以及關於我與實戰案例頁是否公開，SHALL 屬於首頁草稿：儲存後只反映在預覽，發布後才影響前台所有版型。
系統 SHALL NOT 提供其他後台表單修改這些開關。

#### Scenario: 在草稿關閉頁面
- **GIVEN** 關於我與實戰案例頁已公開
- **WHEN** 編輯者在首頁草稿關閉其中一頁並儲存
- **THEN** 草稿預覽的導覽不再列出該頁，訪客仍可開啟該頁

#### Scenario: 發布會改變頁面是否公開
- **GIVEN** 草稿會公開或關閉關於我或實戰案例頁
- **WHEN** 管理者按「發布」
- **THEN** 系統先說明哪些頁面會公開、哪些會回應 404，確認後才發布，取消則草稿與公開內容都不變

#### Scenario: 沒有開關的舊草稿或舊版本
- **GIVEN** 草稿或變更紀錄建立於開關併入首頁草稿之前
- **WHEN** 發布該草稿，或還原該版本後發布
- **THEN** 舊草稿沿用公開的值；還原舊版本時沿用現有草稿的值，沒有草稿則沿用公開的值

### Requirement: Draft Permission Rollout
系統 SHALL 提供 `pages:draft` 權限。升級 SHALL 只將它授予管理者，既有的其他角色不變。

#### Scenario: 升級既有網站
- **WHEN** 既有網站部署新版本
- **THEN** 編輯者角色的權限不變，管理者可在角色頁自行授予

#### Scenario: 新安裝
- **WHEN** 新網站完成初始化
- **THEN** 編輯者預設可管理分類、標籤與頁面草稿，但不能發布首頁與關於我
