/**
 * 在已設定 DATABASE_URL 的 web 目錄或正式容器內執行 node scripts/check-slugs.js。
 * 逐行輸出異常資料（含回收桶）的 JSON，無輸出代表未發現異常，查詢失敗回傳 1。
 */
const { PrismaClient } = require("@prisma/client");
const { slugError } = require("./slug-format");

const db = new PrismaClient();

/** 僅讀取識別碼和代稱，控制字元由 JSON 編碼。 */
async function checkSlugs() {
  for (const model of ["post", "category", "tag"]) {
    const rows = await db[model].findMany({ select: { id: true, slug: true } });
    for (const { id, slug } of rows) {
      const error = slugError(slug, model === "post");
      if (error) console.log(JSON.stringify({ model, id, slug, error }));
    }
  }
}

checkSlugs()
  .catch((error) => {
    console.error("檢查網址代稱失敗", error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
