-- 舊 seed 寫入的示範文案原本沒有顯示在前台；改版後會公開顯示，且「每週兩封」與訂閱同意聲明的
-- 「最多每週一次」矛盾。只清除與舊示範字串完全相同的值，改過任何一個字的文案都保留。
-- 這是「既有文案維持原值」的例外。重複執行結果相同。
UPDATE "SiteSetting" SET "newsletterTitle" = NULL WHERE "newsletterTitle" = '每週兩封，帶你精讀內容策略與設計實務';
UPDATE "SiteSetting" SET "newsletterDesc" = NULL WHERE "newsletterDesc" = '以繁體中文精選案例、框架與模板。訂閱後將收到最新文章與工作坊第一手資訊。';
