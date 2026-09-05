# Domain Docs

## 文件結構

採用 single-context：

- `CONTEXT.md`：全專案領域詞彙。
- `docs/adr/`：架構決策，索引為 `docs/adr/README.md`。
- `web/src/`：應用程式碼。

## 閱讀規則

探索程式碼前，先讀根目錄的 `CONTEXT.md`，
再依 `docs/adr/README.md` 閱讀與任務相關的 ADR。

若未來存在 `CONTEXT-MAP.md`，依其中指引閱讀相關 context
的詞彙表與 ADR。

上述文件缺少時繼續工作；待領域詞彙或決策確立後，
再由 domain-modeling 技能按需建立。

## 詞彙與決策

議題、設計提案、假設與測試名稱應沿用 `CONTEXT.md` 的領域詞彙。
需要的概念尚未收錄時，先確認是否已有既定名稱；
確有缺口則記錄供 domain-modeling 處理。

提案若與既有 ADR 衝突，明確指出 ADR 編號、衝突內容
及重新討論的理由。
