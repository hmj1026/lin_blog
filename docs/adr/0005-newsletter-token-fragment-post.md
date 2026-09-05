# ADR 0005: Newsletter 憑證使用 URL fragment 與 POST

## 狀態

✅ 已採納

## 上下文

確認與取消訂閱連結需要攜帶秘密憑證。若憑證位於 URL path 或 query，可能進入 Nginx access log、瀏覽器歷史與 HTTP referrer；若 GET 直接改變狀態，郵件安全掃描器也可能在讀者操作前自動確認或取消訂閱。

## 決策

確認與取消訂閱憑證使用 URL fragment 傳遞，由 Client Component 讀取後放入 POST body。伺服器只保存隨機 opaque token 的 hash；任何 GET 請求都不改變訂閱狀態。狀態轉移須原子比對目前狀態與 token hash，過時 token 不得覆蓋較新的狀態；有效期內重播已使用 token 時回傳相同成功結果，但不重複執行狀態轉移。

## 後果

- 憑證不會出現在初始 HTTP request、Nginx access log 或 HTTP referrer。
- 狀態改變需要瀏覽器明確送出 POST，避免郵件掃描器僅開啟連結就觸發操作。
- 瀏覽器重送與重複點擊維持冪等，舊連結也不能逆轉較新的訂閱決定。
- 確認與取消訂閱頁面需要 JavaScript；無 JavaScript 時必須顯示清楚、不可誤認為成功的說明。
