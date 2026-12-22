# ADR 0002: 使用 Prisma ORM

狀態：已採納（2024-01）

需要型別安全的 PostgreSQL 存取與 migration，因此使用 Prisma，schema 在 `web/prisma/schema.prisma`。當時未採用 TypeORM（型別支援較弱）、Drizzle（社群較小）與 Knex.js（只是查詢產生器）。代價是複雜查詢要寫 raw SQL。
