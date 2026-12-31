-- 服務項目頁的初始內容：只建立未發布的草稿，發布前訪客看不到。
-- 已有公開內容、草稿或變更紀錄時不建立，不會覆蓋或重建站長處理過的內容。
INSERT INTO "PageDraft" ("page", "content", "baseRevision", "restored", "updatedAt")
SELECT 'services', $json${
  "title": "從行銷策略出發，找到適合品牌的成長方法",
  "intro": "協助品牌整合內容、搜尋、廣告與 AI 工具，先把問題釐清，再決定做什麼。",
  "concerns": [
    { "text": "廣告和社群都有做，卻沒有整體方向", "serviceId": "brand-strategy" },
    { "text": "網站有流量，卻沒有人詢問", "serviceId": "search-marketing" },
    { "text": "想導入 AI，不知道從哪裡開始", "serviceId": "ai-automation" }
  ],
  "services": [
    {
      "id": "brand-strategy", "name": "品牌與行銷策略",
      "summary": "先弄清楚賣給誰、為什麼選你，再決定預算放在哪裡。",
      "items": ["品牌定位與競品分析", "顧客旅程盤點", "年度行銷規劃"], "enabled": true
    },
    {
      "id": "search-marketing", "name": "SEO／AIO／GEO 搜尋行銷",
      "summary": "讓客人搜尋問題時，能在 Google 與 AI 回答中看到你。",
      "items": ["關鍵字與內容布局", "網站架構建議", "AI 搜尋能見度優化"], "enabled": true
    },
    {
      "id": "social-content", "name": "社群與內容經營",
      "summary": "讓貼文累積信任，不只換來一次曝光。",
      "items": ["帳號定位與內容策略", "圖文企劃與品牌視覺", "LINE 官方帳號規劃"], "enabled": true
    },
    {
      "id": "digital-ads", "name": "數位廣告與成效優化",
      "summary": "把預算、素材與到達頁一起看，找出該先修哪一段。",
      "items": ["Google Ads 與 Meta Ads", "廣告預算規劃", "GA4 數據分析"], "enabled": true
    },
    {
      "id": "ai-automation", "name": "AI 行銷與流程自動化",
      "summary": "把重複的工作交給流程，留時間給判斷與創意。",
      "items": ["內容產線與知識庫建置", "行銷報表自動化", "企業工作流程規劃"], "enabled": true
    }
  ],
  "caseId": "",
  "steps": [
    { "title": "了解需求", "description": "說明目標、現況與限制。" },
    { "title": "盤點現況", "description": "檢查網站、社群、廣告與數據。" },
    { "title": "提出方案", "description": "列出優先順序、範圍與時程。" },
    { "title": "執行", "description": "依約定項目進行，固定回報。" },
    { "title": "檢查成效", "description": "對照目標，決定下一步。" }
  ],
  "seoTitle": "",
  "seoDescription": "",
  "ogImage": "",
  "published": false
}$json$::jsonb, 0, false, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "SitePage" WHERE "key" = 'services')
  AND NOT EXISTS (SELECT 1 FROM "PageDraft" WHERE "page" = 'services')
  AND NOT EXISTS (SELECT 1 FROM "ContentRevision" WHERE "resourceType" = 'services');
