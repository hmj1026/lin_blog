const { existsSync } = require("node:fs");
const path = require("node:path");

// Prisma 7 不再自動讀取 .env。Next.js 以外的入口（Prisma 指令、腳本、測試）先載入這個檔案；已設定的環境變數優先。
const envFile = path.join(__dirname, "../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);
