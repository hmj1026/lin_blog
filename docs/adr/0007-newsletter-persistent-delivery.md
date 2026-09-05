# ADR 0007: Newsletter 服務信件採用持久化工作

## 狀態

已採納；演進 ADR 0006 的回應後 best-effort 傳輸。保留 ADR 0004 的 Double Opt-in 與 ADR 0005 的 fragment／明確 POST 決策。

## 上下文與決策

回應後工作無法跨程序中斷續辦。改用既有 PostgreSQL，將申請與必要寄送工作在同一交易保存；每 5 分鐘 maintenance 呼叫唯一 application dispatcher，不新增 Redis、SDK 或 worker 主機。公開回應仍為泛化 202，HTTP handler 不等待或啟動 provider。

## 後果

- 初次確認工作依申請輪次去重，合法後續重寄保留 10 分鐘冷卻；在 dispatch 時才準備憑證。
- 全域 worker lease 與原子配額預留協調重疊 Cron；工作轉為 SENDING、保存憑證及穩定冪等鍵後，交易即提交，再開始 HTTP。這是寄送開始授權的協調點。已有有效授權時，關閉及確認／取消在交易外等待工作結束才回報生效，retention 略過；SENDING 不代表 HTTP 已開始。送前另檢查最新時間／lease，預算不足且未發送時撤回預留。
- 全域 HTTP 起始速率保守採前次完成後至少一秒；每輪最多 10 次 attempt／20 秒，單件 timeout 5 秒。預留以 UTC 日／月計算，provider 拒絕可釋放，結果不明則保留。
- 工作只存識別、憑證中繼資料與配置／訊息雜湊，不保存明文 token、信件 body 或重複 Email。刪除申請一併移除工作，配額只保留 aggregate。
- Provider 接受不代表到信或 CONFIRMED。中斷、網路錯誤及無法確認的 provider 錯誤採 UNKNOWN；#63 加入同 key／同 payload 的有限重試與人工核對，最多四次且受 23 小時／憑證／申請期限約束。結果不明後的拒絕不能恢復未知預算；人工結案不聲稱接受或送達。

這個選擇增加交易、lease 與配額管理的複雜度，換取可跨重啟的工作與可審查失敗狀態；不承諾端到端 exactly-once 或最終送達。
