import { execSync } from "node:child_process";
import { createPrismaClient } from "../../src/lib/prisma-client";
import { INTEGRATION_WORKERS, resolveTestDatabaseUrl, toMaintenanceDatabaseUrl, withDatabaseSuffix } from "./helpers/test-database-url";

/**
 * Vitest globalSetup：整個整合測試執行只跑一次，且在獨立的 process 中執行
 * （因此這裡對 `process.env` 的修改不會傳遞到各測試檔案的 process；每個
 * 測試檔仍須自行在 `setupFiles` 內設定 `DATABASE_URL`）。
 *
 * 1. 重建範本資料庫並執行 `prisma migrate deploy`，套用與開發庫相同的 schema。
 * 2. 由範本複製出每個 worker 的資料庫，只需執行一次 migration。
 *
 * 範本與 E2E 使用的 `lin_blog_test` 分開，E2E 的連線不會使複製失敗。
 */
export default async function globalSetup() {
  const baseUrl = resolveTestDatabaseUrl();
  const templateUrl = withDatabaseSuffix(baseUrl, "_template");
  const nameOf = (url: string) => new URL(url).pathname.slice(1);
  const maintenance = createPrismaClient(toMaintenanceDatabaseUrl(baseUrl));
  const recreate = async (name: string, options = "") => {
    await maintenance.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await maintenance.$executeRawUnsafe(`CREATE DATABASE "${name}" ${options}`);
  };

  try {
    await recreate(nameOf(templateUrl));
    runMigrations(templateUrl);
    for (let worker = 1; worker <= INTEGRATION_WORKERS; worker++) {
      const name = nameOf(withDatabaseSuffix(baseUrl, `_w${worker}`));
      await recreate(name, `TEMPLATE "${nameOf(templateUrl)}"`);
      // 測試資料不需要在當機後保留，提交時不等寫入磁碟；鎖定與交易行為不變
      await maintenance.$executeRawUnsafe(`ALTER DATABASE "${name}" SET synchronous_commit = off`);
    }
  } finally {
    await maintenance.$disconnect();
  }
}

function runMigrations(databaseUrl: string): void {
  execSync("pnpm exec prisma migrate deploy", {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "inherit",
  });
}
