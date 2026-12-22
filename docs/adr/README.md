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

## ADR 格式

每個 ADR 應包含：
1. **標題**：簡短描述決策
2. **狀態**：提議中 / 已採納 / 已廢棄 / 已取代
3. **上下文**：為什麼需要這個決策
4. **決策**：我們決定做什麼
5. **後果**：這個決策的影響
