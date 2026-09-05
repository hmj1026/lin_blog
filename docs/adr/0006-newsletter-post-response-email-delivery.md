# ADR 0006: Newsletter 於回應後寄送服務信件

## 狀態

已由 [ADR 0007](0007-newsletter-persistent-delivery.md) 取代。本文保留第一階段 best-effort 傳輸的歷史決策。

## 上下文

若公開訂閱或管理請求同步等待 Email provider，只有需要寄信的 Email 狀態會承受外部呼叫延遲，回應時間因此可能成為 Email enumeration 側通道。專案目前也沒有 queue、transactional outbox 或 worker 基礎設施。

## 決策

系統先原子保存訂閱關係與 opaque token hash，向所有合格請求回傳相同的泛化 `202`，再使用 Next.js `after()` 於回應送出後 best-effort 呼叫 Email adapter。第一階段不建立 outbox；回應後工作若因程序中斷或 provider 失敗而遺失，由受冷卻限制的冪等重新提交修復。

## 後果

- 公開回應不等待 provider，Email 狀態不會透過外部呼叫延遲形成明顯 timing 差異。
- 程序在回應後工作完成前中斷時，確認或管理信可能不會送達。
- 讀者可在冷卻期後重試，系統重寄仍有效的相同 token，避免舊連結被不必要地撤銷。
- 後續已在不改變公開回應契約的前提下，以 PostgreSQL 持久化工作取代 best-effort 工作；目前行為見 ADR 0007。
