import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { maintenanceOrchestrator } from "@/modules/maintenance";
import { inquiryRepositoryPrisma } from "@/modules/inquiries/infrastructure/prisma/inquiry.repository.prisma";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const DAY = 24 * 60 * 60 * 1000;

async function seed() {
  const { id: typeId } = await prisma.inquiryType.create({ data: { slug: "project", name: "接案合作" } });
  const base = { typeId, typeName: "接案合作", name: "n", email: "a@b.test", message: "m", details: { schedule: "保密的日期" }, consentVersion: "v" };
  const received = (daysAgo: number) => {
    const createdAt = new Date(Date.now() - daysAgo * DAY);
    return { createdAt, expiresAt: new Date(createdAt.getTime() + 180 * DAY) };
  };
  await prisma.contactInquiry.createMany({
    data: [
      { ...base, submissionId: "day-180", ...received(180) },
      { ...base, submissionId: "day-180-deleted", ...received(181), deletedAt: new Date() },
      { ...base, submissionId: "day-179", ...received(179.9) },
    ],
  });
}
const remaining = async () => (await prisma.contactInquiry.findMany()).map((row) => row.submissionId);

/** 內容出現在哪些資料表。 */
async function tablesContaining(text: string) {
  const tables = await prisma.$queryRaw<Array<{ name: string }>>`SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`;
  const found: string[] = [];
  for (const { name } of tables) {
    const [{ count }] = await prisma.$queryRawUnsafe<Array<{ count: number }>>(
      `SELECT count(*)::int AS count FROM "${name}" AS t WHERE strpos(to_jsonb(t)::text, $1) > 0`, text);
    if (count > 0) found.push(name);
  }
  return found;
}

describe("合作聯絡到期清除（排程維護工作）", () => {
  beforeEach(async () => {
    await truncateAll(prisma);
    await seed();
  });
  afterAll(() => prisma.$disconnect());

  it("滿 180 天（含已刪除）永久清除，未滿的保留，並記錄執行時間", async () => {
    const before = Date.now();

    const result = await maintenanceOrchestrator.run();

    expect(result.failedJobs).not.toContain("inquiry-retention");
    expect(await remaining()).toEqual(["day-179"]);
    // 選填欄位和聯絡存在同一列，到期時一併刪除，沒有留在其他資料表
    expect(await prisma.contactInquiry.count({ where: { details: { path: ["schedule"], equals: "保密的日期" } } })).toBe(1);
    expect(await tablesContaining("保密的日期")).toEqual(["ContactInquiry"]);
    expect((await inquiryRepositoryPrisma.lastPurgedAt())!.getTime()).toBeGreaterThanOrEqual(before);
  });

  it("清除工作失敗時其他維護工作仍完成", async () => {
    const spy = vi.spyOn(inquiryRepositoryPrisma, "purgeExpired").mockRejectedValueOnce(new Error("down"));

    const result = await maintenanceOrchestrator.run();

    expect(result.failedJobs).toContain("inquiry-retention");
    expect(result.failedJobs).not.toContain("audit-retention");
    expect(await remaining()).toHaveLength(3);
    spy.mockRestore();
  });
});
