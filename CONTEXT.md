# Domain Glossary

專案領域詞彙表。架構審查與設計討論以此處的名稱為準。

## 內容管線（Content Pipeline）

使用者撰寫的 HTML 內容從存檔到渲染的完整安全路徑。單一 deep module（規劃位置：`web/src/lib/content-pipeline/`），對外兩個 interface：

- **存檔端** `sanitizeContentByMode(html, mode)`：依內容模式選擇 sanitizer（嚴格 allowlist / 寬鬆 allowlist + CSS 硬化）。posts 與 site-settings（About）共用，不得各自複製判斷。
- **渲染端** `prepareForRender(html, mode) → { html, tocItems, strategy }`：`strategy` 為 `"iframe"` 或 `"inline"`，頁面只依 strategy 渲染，不得自行讀旗標選函式。`mode=false` 時管線以嚴格 sanitizer 重消毒（取代舊的弱正則 `stripDangerousAttributes`），使旗標與內容去同步時仍安全。

不變量：**旗標→sanitizer→renderer 三元組不可分離**——內容模式的判斷只存在於內容管線 module 內。

## 內容模式（Content Mode）

`allowRawHtml` 旗標的領域意義：`false` = 視覺模式（TipTap，嚴格 allowlist，inline 渲染）；`true` = 原始 HTML 模式（寬鬆 allowlist，iframe sandbox 渲染，真正安全邊界是 sandbox 無 `allow-same-origin`）。

出現位置：posts 的 `allowRawHtml`、site-settings 的 `aboutAllowRawHtml`。

## Newsletter 訂閱

**訂閱關係（Newsletter Subscription）**：
一個正規化 Email 與 Newsletter 之間的單一關係，涵蓋申請、確認、取消與重新申請；同一 Email 同時只有一個目前狀態。
_避免：訂閱資料列、訂閱者帳號_

**訂閱申請（Subscription Request）**：
讀者以 Email 表達訂閱意願、但尚未完成確認的請求；訂閱申請不屬於可寄送的訂閱名單。
_避免：待確認訂閱者、未驗證訂閱者_

**訂閱者（Subscriber）**：
已確認 Email 與訂閱意願，且目前仍同意接收 Newsletter 的讀者。
_避免：聯絡人、訂閱申請人_

**可寄送名單（Deliverable Audience）**：
目前仍有效的訂閱者集合；訂閱申請與寄送抑制紀錄都不屬於此名單。
_避免：所有訂閱紀錄、聯絡人名單_

**取消訂閱（Unsubscription）**：
訂閱者撤回接收 Newsletter 的同意；取消後不再屬於可寄送的訂閱名單。
_避免：刪除訂閱_

**寄送抑制紀錄（Suppression Record）**：
取消訂閱後保留的最小紀錄，用來阻止系統再次誤寄；它不是有效訂閱，也不保留非必要的姓名。
_避免：封鎖名單、已刪除訂閱者_

**管理訂閱（Subscription Management）**：
讀者在證明 Email 所有權後，自助管理目前訂閱關係的流程；第一階段只包含取消訂閱。
_避免：管理員代辦、訂閱者後台_

**訂閱識別資料（Subscription Identity Data）**：
辨識訂閱關係所需的最小資料；Email 為必要資料，姓名為選填且只屬於已確認訂閱的資料。
_避免：訂閱者個資_

**同意聲明版本（Consent Notice Version）**：
讀者確認訂閱時所接受之 Newsletter 說明的版本識別，不包含請求來源或裝置資訊。
_避免：隱私政策快照、同意內容_

**Newsletter 同意聲明（Newsletter Consent Notice）**：
讀者申請與確認訂閱時可見的固定承諾，說明資料用途、寄送範圍與退出方式；每份聲明都有明確版本。
_避免：行銷條款、隱私政策全文_

**站點隱私說明（Site Privacy Notice）**：
對所有訪客公開的整站資料處理說明，涵蓋 Newsletter、瀏覽分析、第三方驗證、Cookie、安全與保存政策。
_避免：Newsletter 同意聲明、法律保證_

**文章通知（Post Update）**：
提供已確認訂閱者的新文章彙整通知，最多每週一次；不包含廣告、第三方促銷或資料轉售。
_避免：行銷信、促銷活動_

**訂閱服務信件（Subscription Service Email）**：
完成確認或管理訂閱所必要的 transactional email，不屬於文章通知，也不受文章通知頻率限制。
_避免：Newsletter、文章通知_

**寄送工作（Delivery Job）**：
一次已授權的服務信件寄送請求；可能包含多次傳輸嘗試，但不改變讀者的訂閱同意狀態。
_避免：已寄達信件、訂閱狀態_

**傳輸嘗試（Delivery Attempt）**：
為履行同一寄送工作而向寄信服務提出的一次請求；嘗試不代表對方已接受。
_避免：新增寄送工作、已收到信件_

**結果不明（Unknown Outcome）**：
無法確認寄信服務是否已接受工作的狀態；需要保留核對可能，不能當作確定失敗或讀者已收到。
_避免：未寄出、寄送成功_
