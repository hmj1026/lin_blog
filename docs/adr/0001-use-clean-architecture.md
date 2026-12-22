# ADR 0001: 採用 Clean Architecture

狀態：已採納（2024-01）

業務邏輯要能脫離框架測試，日後也能更換技術。因此 `web/src/modules/` 按業務領域分模組，每個模組分為 domain、application、infrastructure 三層，UI 與 API 路由在外層。代價是小功能也要跨多個檔案。
