import { readFileSync } from "node:fs";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";

const migration = path.resolve(__dirname, "../../../prisma/migrations/20270104000000_seed_calculators/migration.sql");

/** 重跑建立內建試算器的 migration；清空資料表後，測試由此取回兩筆試算器。 */
export async function seedCalculators(client: PrismaClient) {
  const statements = readFileSync(migration, "utf8").replace(/^--.*$/gm, "").split(";").map((sql) => sql.trim()).filter(Boolean);
  for (const sql of statements) await client.$executeRawUnsafe(sql);
}

export const builtinCalculator = (client: PrismaClient, calculatorKey: "ad-budget" | "ad-performance" = "ad-budget") =>
  client.tool.findUniqueOrThrow({ where: { calculatorKey } });
