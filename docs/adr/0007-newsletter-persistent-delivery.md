# ADR 0007: Newsletter 服務信件採用持久化工作

## 狀態

已採納；演進 ADR 0006 的回應後 best-effort 傳輸。保留 ADR 0004 的 Double Opt-in 與 ADR 0005 的 fragment／明確 POST 決策。

## 上下文與決策

回應後工作無法跨程序中斷續辦；延後收集又要求日後能由管理員以固定範圍安全補寄。改用既有 PostgreSQL，將申請與必要寄送工作在同一交易保存；每 5 分鐘 maintenance 呼叫唯一 application dispatcher，不新增 Redis、SDK 或 worker 主機。公開回應仍為泛化 202，HTTP handler 不等待或啟動 provider。

收集與寄信採獨立持久化開關。寄信未啟用或配置缺漏時仍可保存具政策快照的延後申請，不建立工作或 token。啟用外部寄送、管理者測試、補寄開始與恢復都由同一 readiness 解析器及配置 fingerprint 判斷，避免 UI、API 與 worker 各自建立規則。

## 後果

- 初次確認工作依申請輪次去重，合法後續重寄保留 10 分鐘冷卻；在 dispatch 時才準備憑證。
- 全域 worker lease 與原子配額預留協調重疊 Cron；工作轉為 SENDING、保存憑證及穩定冪等鍵後，交易即提交，再開始 HTTP。這是寄送開始授權的協調點。已有有效授權時，關閉及確認／取消在交易外等待工作結束才回報生效，retention 略過；SENDING 不代表 HTTP 已開始。送前另檢查最新時間／lease，預算不足且未發送時撤回預留。
- 全域 HTTP 起始速率保守採前次完成後至少一秒；每輪最多 10 次 attempt／20 秒，單件 timeout 5 秒。預留以 UTC 日／月計算，provider 拒絕可釋放，結果不明則保留。
- 工作只存識別、憑證中繼資料與配置／訊息雜湊，不保存明文 token、信件 body 或重複 Email。刪除申請一併移除工作，配額只保留 aggregate。
- Provider 接受不代表到信或 CONFIRMED。中斷、網路錯誤及無法確認的 provider 錯誤採 UNKNOWN；#63 加入同 key／同 payload 的有限重試與人工核對，最多四次且受 23 小時／憑證／申請期限約束。結果不明後的拒絕不能恢復未知預算；人工結案不聲稱接受或送達。
- 本地預算使用 PostgreSQL 原子計數，以 UTC 日 80、月 2,400、補寄日 60 為預設；一般確認、管理與測試信優先於補寄。管理者測試只能寄往環境固定收件人，且補寄開始／恢復需要相同配置在最近 24 小時內有 provider 接受證據。
- 補寄預覽由伺服器固定截止、規則版本與候選，僅提供六類 aggregate；開始時重查狀態，截止後的新申請不加入。批次開始冪等，暫停／恢復／取消沿用同一 dispatcher 與安全重試規則。
- 預覽成員在建立批次工作後移除；Subscriber 與工作保存期結束後，批次只保留 aggregate 進度。API、log 與稽核不得保存或回傳預覽收件人、明文 token、信件 body 或 provider payload。

這個選擇增加交易、lease、readiness、預覽與配額管理的複雜度，換取可跨重啟的工作、固定補寄範圍與可審查失敗狀態；不承諾端到端 exactly-once、最終送達或預估日完成。
