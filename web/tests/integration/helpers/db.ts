import type { Prisma, PrismaClient } from "@prisma/client";
import { createPrismaClient } from "../../../src/lib/prisma-client";
import { resolveTestDatabaseUrl } from "./test-database-url";

/**
 * 建立一個明確綁定到整合測試資料庫的 PrismaClient。
 *
 * 不依賴 `@/lib/db` 的全域單例，避免測試與（未來可能存在的）app 層
 * 共用同一個 client 實例造成生命週期耦合；每個測試檔自行建立、自行
 * `$disconnect()`。
 */
export function createTestPrismaClient(): PrismaClient {
  return createPrismaClient(resolveTestDatabaseUrl());
}

/**
 * 等到指定數量的連線正在等待鎖；由持有鎖的交易呼叫，確保其他操作已走到鎖的位置。
 *
 * PostgreSQL 沒有「開始等待鎖」的通知，只能查詢；最多查 200 次、每次間隔 5 毫秒，
 * 數量不足就失敗。
 */
export async function waitUntilBlocked(tx: Prisma.TransactionClient, connections = 1): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    // 連線清單在同一交易內會被快取，不清除就看不到之後才建立的連線
    await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
    const [{ waiting }] = await tx.$queryRaw<Array<{ waiting: number }>>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`;
    if (waiting >= connections) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`等待鎖的連線不足 ${connections} 個`);
}

/**
 * 清空測試資料庫所有 public schema 資料表（`_prisma_migrations` 除外），
 * 並重設自增序號，讓每個測試檔案都從乾淨狀態開始。
 *
 * 只清有資料的表：清空表的成本與是否有資料無關，而每個測試只用到少數幾張。
 */
export async function truncateAll(client: PrismaClient): Promise<void> {
  await client.$executeRawUnsafe(`DO $$
    DECLARE
      name text;
      used boolean;
      tables text[] := '{}';
    BEGIN
      FOR name IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' LOOP
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I)', name) INTO used;
        IF used THEN tables := tables || format('public.%I', name); END IF;
      END LOOP;
      IF cardinality(tables) > 0 THEN
        EXECUTE 'TRUNCATE TABLE ' || array_to_string(tables, ', ') || ' RESTART IDENTITY CASCADE';
      END IF;
    END $$`);
}
