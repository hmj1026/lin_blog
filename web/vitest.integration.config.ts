import "./scripts/load-env.js";
import { defineConfig } from "vitest/config";
import path from "path";
import { INTEGRATION_WORKERS } from "./tests/integration/helpers/test-database-url";

/**
 * 真實 DB 整合測試設定。
 *
 * 與預設 `vitest.config.ts` 分離，避免這些測試在 `npm run test`（CI 無
 * postgres 可用）中被誤跑。每個 worker 使用自己的資料庫（見 global-setup.ts），
 * 因此測試檔可以並行，查詢整張表的測試也不會讀到其他檔案的資料。
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "server-only": path.resolve(__dirname, "./src/test/mocks/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    globalSetup: "./tests/integration/global-setup.ts",
    setupFiles: "./tests/integration/setup.ts",
    include: ["tests/integration/**/*.test.ts"],
    maxWorkers: INTEGRATION_WORKERS,
    // 各 worker 共用同一個資料庫伺服器，主機忙碌時單項可能超過預設的 5 秒
    testTimeout: 20_000,
    coverage: {
      enabled: false,
    },
  },
});
