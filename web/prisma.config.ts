import "./scripts/load-env.js";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  // 產生 client 不需要連線，因此這裡不檢查是否已設定
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
