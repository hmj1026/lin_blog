import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const SEED_TITLE = "每週兩封，帶你精讀內容策略與設計實務";
const SEED_DESC = "以繁體中文精選案例、框架與模板。訂閱後將收到最新文章與工作坊第一手資訊。";

/** 對已套用過 migration 的資料庫再次執行同一份 SQL。 */
async function migrate() {
  const sql = readFileSync(path.resolve(__dirname, "../../prisma/migrations/20261225060100_clear_legacy_newsletter_copy/migration.sql"), "utf8");
  const statements = sql.split("\n").filter((line) => !line.startsWith("--")).join("\n").split(";");
  for (const statement of statements.map((part) => part.trim()).filter(Boolean)) {
    await prisma.$executeRawUnsafe(statement);
  }
}

/** 寫入一筆文案後執行 migration，回傳結果。 */
async function migrated(newsletterTitle: string | null, newsletterDesc: string | null) {
  await prisma.siteSetting.create({ data: { key: "default", newsletterTitle, newsletterDesc } });
  await migrate();
  return prisma.siteSetting.findUniqueOrThrow({ where: { key: "default" }, select: { newsletterTitle: true, newsletterDesc: true } });
}

describe("清除舊 seed 示範電子報文案的 migration", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it.each([
    ["兩欄都與舊 seed 相同", SEED_TITLE, SEED_DESC, null, null],
    ["只有標題相同", SEED_TITLE, "自己的說明", null, "自己的說明"],
    ["只有說明相同", "自己的標題", SEED_DESC, "自己的標題", null],
    ["差一字", SEED_TITLE.slice(0, -1), `${SEED_DESC} `, SEED_TITLE.slice(0, -1), `${SEED_DESC} `],
    ["已自訂", "晴天週報", "每週一篇", "晴天週報", "每週一篇"],
    ["空值", null, null, null, null],
    ["空字串", "", "", "", ""],
  ])("%s", async (_name, title, desc, expectedTitle, expectedDesc) => {
    expect(await migrated(title, desc)).toEqual({ newsletterTitle: expectedTitle, newsletterDesc: expectedDesc });
  });

  it("重複執行結果不變，之後自訂的文案也不受影響", async () => {
    await migrated(SEED_TITLE, SEED_DESC);
    await migrate();
    await prisma.siteSetting.update({ where: { key: "default" }, data: { newsletterTitle: "新標題" } });
    await migrate();

    expect(await prisma.siteSetting.findUniqueOrThrow({ where: { key: "default" } }))
      .toMatchObject({ newsletterTitle: "新標題", newsletterDesc: null });
  });
});
