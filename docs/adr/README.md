# Architecture Decision Records

本目錄記錄專案的重要架構決策。

## 索引

| ADR | 標題 | 狀態 | 日期 |
|-----|------|------|------|
| [0001](0001-use-clean-architecture.md) | 採用 Clean Architecture | ✅ 已採納 | 2024-01 |
| [0002](0002-use-prisma-orm.md) | 使用 Prisma ORM | ✅ 已採納 | 2024-01 |
| [0003](0003-eslint-enforce-architecture.md) | ESLint 強制架構規則 | ✅ 已採納 | 2024-01 |
| [0004](0004-newsletter-double-opt-in.md) | Newsletter 採用 Double Opt-in 同意生命週期 | ✅ 已採納 | 2026-09 |
| [0005](0005-newsletter-token-fragment-post.md) | Newsletter 憑證使用 URL fragment 與 POST | ✅ 已採納 | 2026-09 |
| [0006](0006-newsletter-post-response-email-delivery.md) | Newsletter 於回應後寄送服務信件 | 已由 0007 取代 | 2026-09 |
| [0007](0007-newsletter-persistent-delivery.md) | Newsletter 服務信件採用持久化工作、readiness 與補寄批次 | ✅ 已採納；取代 0006 | 2026-09 |
| [0008](0008-public-page-isr-and-invalidation.md) | 公開頁以 ISR 快取，內容異動時整站失效 | ✅ 已採納 | 2026-12 |
| [0009](0009-built-in-site-layouts.md) | 內建兩種版型，由後台切換與預覽 | ✅ 已採納 | 2026-12 |
| [0010](0010-site-layout-registry.md) | 以登錄方式管理多套內建版型 | ✅ 已採納；部分由 0011 取代 | 2026-12 |
| [0011](0011-layout-content-arrangement-layers.md) | 版型分為內容、編排與版型三層，內頁可由版型自訂 | ✅ 已採納 | 2026-12 |
| [0012](0012-separate-draft-for-published-posts.md) | 已發布內容的修改存放在獨立的草稿資料表 | ✅ 已採納 | 2026-12 |
| [0013](0013-marketing-tools-storage.md) | 工具存放在獨立資料表，公式寫在程式 | ✅ 已採納 | 2027-01 |
