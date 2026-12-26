require("./load-env");
const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");

/** 供正式容器內的腳本使用，連線設定須與 src/lib/prisma-client.ts 一致。 */
function createPrismaClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("缺少 DATABASE_URL，無法連線資料庫");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, connectionTimeoutMillis: 10_000 }) });
}

module.exports = { createPrismaClient };
