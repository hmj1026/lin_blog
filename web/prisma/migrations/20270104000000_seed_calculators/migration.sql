-- 內建試算器：後台不能新增，由此建立未上架的資料列，站長改好後自行上架。
-- 代稱或試算器代號已存在時略過，不覆蓋站長內容。
INSERT INTO "Tool" ("id", "slug", "kind", "calculatorKey", "content", "updatedAt")
VALUES
  ('ctooladbudget0001', 'ad-budget', 'CALCULATOR', 'ad-budget', $json${
    "name": "廣告預算試算器",
    "summary": "輸入想要的成交數，反推需要多少預算。",
    "whenToUse": "準備投廣告，但不知道一個月該抓多少錢。",
    "next": { "type": "none" }, "seoTitle": "", "seoDescription": "", "ogImage": "",
    "defaults": { "deals": 20, "closeRate": 25, "inquiryRate": 3, "costPerClick": 12, "grossProfitPerDeal": 3000 }
  }$json$::jsonb, CURRENT_TIMESTAMP),
  ('ctooladperformance1', 'ad-performance', 'CALCULATOR', 'ad-performance', $json${
    "name": "廣告成效計算機",
    "summary": "用毛利率算出損益兩平，看廣告有沒有賺錢。",
    "whenToUse": "廣告有帶來訂單，想確認扣掉廣告費後有沒有賺。",
    "next": { "type": "none" }, "seoTitle": "", "seoDescription": "", "ogImage": "",
    "defaults": { "adSpend": 30000, "revenue": 120000, "grossMarginRate": 45 }
  }$json$::jsonb, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;
