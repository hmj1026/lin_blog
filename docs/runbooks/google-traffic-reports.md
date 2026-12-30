# 連接 GA4 與 Search Console

讓後台讀取 GA4 與 Search Console 的報表。兩者可分開設定；沒有設定時網站照常運作，後台「流量分析」會顯示「尚未設定」。

這裡只負責讀取報表。網站是否送出瀏覽資料由 `NEXT_PUBLIC_GA_ID` 決定，見 [第三方分析與追蹤設定](../frontend-features.md)。

## 1. 建立服務帳戶

在 Google Cloud Console 操作：

1. 建立或選擇一個專案。
2. 啟用 **Google Analytics Data API** 與 **Google Search Console API**。
3. 建立服務帳戶，不需要授予任何專案角色。
4. 為服務帳戶建立 JSON 金鑰並下載。金鑰等同密碼，不要放進 Git、聊天或截圖。

## 2. 授予檢視權限

使用服務帳戶的電子郵件（`…@….iam.gserviceaccount.com`）：

- **GA4**：在「管理 → 資源存取權管理」加入，角色選「檢視者」。
- **Search Console**：在「設定 → 使用者和權限」加入，權限選「受限制」。

## 3. 設定主機

將金鑰檔轉成一行文字：

```bash
base64 -w0 key.json
```

在主機的 `.env` 填入：

| 變數 | 內容 |
|---|---|
| `GOOGLE_SERVICE_ACCOUNT_KEY_BASE64` | 上一步的輸出 |
| `GA4_PROPERTY_ID` | GA4「管理 → 資源詳細資料」的資源編號，純數字；不是 `G-` 開頭的評估 ID |
| `SEARCH_CONSOLE_SITE_URL` | 網域資源填 `sc-domain:example.com`；網址前置字元資源填完整網址，含結尾斜線 |

確認主機的 `docker-compose.yml` 已包含這三個變數，再重新建立容器。完成後刪除下載的金鑰檔。

## 4. 確認結果

開啟後台「流量分析」，應顯示流量管道、進站趨勢與讀取時間；開啟任一篇文章的側欄，「Google 搜尋字詞」不應顯示錯誤。

| 顯示的原因 | 處理方式 |
|---|---|
| 設定格式有誤 | 重新產生 base64，並確認資源編號是純數字、Search Console 資源格式正確 |
| 服務帳戶金鑰無法登入 | 金鑰已停用或刪除時建立新的；也確認主機時間正確 |
| 沒有檢視權限，或編號、網址不正確 | 重做第 2 步，並核對資源編號與網址 |
| 尚未啟用這個 API | 重做第 1 步的啟用 API，等待幾分鐘 |
| 查詢上限、暫時無法連線 | 稍後再試 |

伺服器日誌的事件為 `traffic_reports.read_failed`，只含報表名稱與原因代碼。

## 資料的限制

- 期間截至台北時間的昨天。GA4 資源的報表時區請設為台北，日期才會一致。
- GA4 最近一兩天的資料可能仍在處理，數字之後會增加。跨日的工作階段兩天各算一次，總數可能略高於 GA4 後台。
- 成功的結果快取約 1 小時，失敗 1 分鐘後可重試；重新啟動容器會清除快取。
- Search Console 的日期以太平洋時間計算，最近兩三天的資料可能尚未提供；每頁只取點擊最高的 100 個搜尋字詞，罕見字詞也不會列出，因此各字詞加總可能少於該頁總數。
- 讀者行動取自 GA4 的重要事件。請在 GA4「管理 → 資料顯示 → 事件」將 `contact_submitted` 與 `newsletter_requested` 標記為重要事件；標記前的資料不會補算，其他重要事件也會一併計入。

## 避免重複計算瀏覽

網站直接載入 GA4，GTM 只放其他標籤。GTM 的「自訂事件」觸發條件請使用完整名稱 `reader.contact_submitted` 或 `reader.newsletter_requested`。事件只含名稱，請勿再轉送到同一個 GA4 資源。

在 `web/` 執行 `npm run check:gtm -- GTM-XXXXXXX G-XXXXXXXXXX`，請換成實際 ID。已匯出 `NEXT_PUBLIC_GTM_ID` 和 `NEXT_PUBLIC_GA_ID` 時可直接執行 `npm run check:gtm`。

- `0` 公開容器未找到相同的 GA4 ID。
- `1` 瀏覽會重複計算，請在 GTM 移除該 GA4 設定並重新發布。
- `2` 無法檢查，請確認 ID、連線與容器發布狀態後重試。
