import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

/** 正式容器內的純 JS 腳本使用 scripts/prisma-client.js，連線設定須與此處一致。 */
export function createPrismaClient(connectionString: string | undefined): PrismaClient {
  if (!connectionString) throw new Error("缺少 DATABASE_URL，無法連線資料庫");
  // pg 不認得 Prisma 的 connection_limit，改由 max 設定
  const limit = Number(new URL(connectionString).searchParams.get("connection_limit"));
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString,
      max: limit > 0 ? limit : 10,
      // pg 預設無限等待；等不到連線時要失敗，不能讓請求一直停住
      connectionTimeoutMillis: 10_000,
    }, {
      onPoolError: (error) => console.error("閒置的資料庫連線中斷", error),
    }),
  });
}
