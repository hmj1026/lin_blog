import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const root = path.resolve(__dirname, "../..");

async function runMigration(name: string) {
  const statements = readFileSync(path.join(root, "prisma/migrations", name, "migration.sql"), "utf8")
    .replace(/^--.*$/gm, "").split(";").map((sql) => sql.trim()).filter(Boolean);
  for (const sql of statements) await prisma.$executeRawUnsafe(sql);
}

const seedTypes = () => runMigration("20261225040100_seed_inquiry_types");

describe("合作聯絡資料遷移（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("已結案資料只改為封存，保留到期日、備註、更新與刪除時間", async () => {
    await seedTypes();
    const type = await prisma.inquiryType.findUniqueOrThrow({ where: { slug: "project" } });
    const before = await prisma.contactInquiry.create({
      data: {
        typeId: type.id, typeName: type.name, submissionId: "legacy", name: "小明", email: "a@example.test",
        message: "合作", consentVersion: "v", status: "CLOSED", note: "保留備註",
        expiresAt: new Date("2027-06-01T00:00:00Z"), updatedAt: new Date("2026-12-15T00:00:00Z"), deletedAt: new Date(),
      },
    });

    await runMigration("20261231090100_archive_closed_inquiries");

    expect(await prisma.contactInquiry.findUniqueOrThrow({ where: { id: before.id } })).toEqual({ ...before, status: "ARCHIVED" });
  });

  it("預設三個類型、網址參數與填寫提示", async () => {
    await seedTypes();

    const types = await prisma.inquiryType.findMany({ orderBy: { sortOrder: "asc" } });
    expect(types.map(({ slug, name, enabled }) => [slug, name, enabled])).toEqual([
      ["project", "接案合作", true],
      ["lecture", "講課邀約", true],
      ["experience", "日常體驗合作", true],
    ]);
    expect(types.every((type) => type.hint && type.deletedAt === null)).toBe(true);
  });

  it("重複套用不新增，也不覆寫業主改過的名稱或復活已刪除的類型", async () => {
    await seedTypes();
    await prisma.inquiryType.update({ where: { slug: "project" }, data: { name: "改過的名稱" } });
    await prisma.inquiryType.update({ where: { slug: "lecture" }, data: { deletedAt: new Date() } });

    await seedTypes();

    expect(await prisma.inquiryType.count()).toBe(3);
    expect((await prisma.inquiryType.findUniqueOrThrow({ where: { slug: "project" } })).name).toBe("改過的名稱");
    expect((await prisma.inquiryType.findUniqueOrThrow({ where: { slug: "lecture" } })).deletedAt).not.toBeNull();
  });

  it("依代稱帶入欄位組，只寫入新欄位；其他類型為無，站長已選的不覆寫", async () => {
    await seedTypes();
    await prisma.inquiryType.update({ where: { slug: "project" }, data: { name: "改過的名稱", enabled: false } });
    await prisma.inquiryType.update({ where: { slug: "experience" }, data: { fieldGroup: "LECTURE" } });
    await prisma.inquiryType.create({ data: { slug: "consulting", name: "接案" } });
    const before = await prisma.inquiryType.findMany({ orderBy: { slug: "asc" } });

    await runMigration("20270101130100_map_inquiry_type_fields");

    const groups: Record<string, string> = { project: "PROJECT", lecture: "LECTURE", experience: "LECTURE", consulting: "NONE" };
    expect(await prisma.inquiryType.findMany({ orderBy: { slug: "asc" } }))
      .toEqual(before.map((type) => ({ ...type, fieldGroup: groups[type.slug] })));
  });

  it("既有站點設定維持原值，表單與通知預設關閉", async () => {
    await prisma.siteSetting.create({ data: { key: "default", showContact: true, contactTitle: "原有標題", contactDesc: "原有說明" } });

    await seedTypes();

    expect(await prisma.siteSetting.findUniqueOrThrow({ where: { key: "default" } })).toMatchObject({
      showContact: true, contactTitle: "原有標題", contactDesc: "原有說明",
      showContactForm: false, inquiryNotifyEnabled: false, inquiryNotifyEmail: null, contactSuccessMessage: null,
    });
  });
});
