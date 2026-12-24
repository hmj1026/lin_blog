import { execFileSync } from "node:child_process";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultInquiryTypes } from "../../prisma/default-inquiry-types";
import { inquiryHandling, inquiryNotification, inquirySettings, inquiryTypes } from "@/modules/inquiries";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { resolveTestDatabaseUrl } from "./helpers/test-database-url";

const prisma = createTestPrismaClient();
const root = path.resolve(__dirname, "../..");

async function createInquiry() {
  const { id: typeId } = await prisma.inquiryType.create({ data: { slug: "project", name: "接案合作" } });
  return prisma.contactInquiry.create({
    data: {
      typeId, typeName: "接案合作", submissionId: "concurrency", name: "n", email: "a@b.test",
      message: "m", consentVersion: "v", expiresAt: new Date(Date.now() + 60_000),
    },
  });
}
const version = async (id: string) => (await inquiryHandling.detail(id)).updatedAt.toISOString();

describe("合作聯絡並行操作（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await prisma.$disconnect();
  });

  it("兩人以同一版本同時更新，只有一人成功，另一人得到 409", async () => {
    const { id } = await createInquiry();
    const updatedAt = await version(id);

    const results = await Promise.allSettled([
      inquiryHandling.update(id, { note: "甲的備註", updatedAt }),
      inquiryHandling.update(id, { status: "REPLIED", updatedAt }),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ status: 409 });
    const saved = await prisma.contactInquiry.findUniqueOrThrow({ where: { id } });
    expect(saved.note === "甲的備註" && saved.status === "REPLIED").toBe(false);
  });

  it("寄送通知不改變版本；兩個分頁同時重寄只寄一封，成功不被失敗覆蓋", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_integration");
    vi.stubEnv("NEWSLETTER_FROM_EMAIL", "Blog <news@example.test>");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://blog.example.test");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    await inquirySettings.update({ inquiryNotifyEmail: "owner@example.test", inquiryNotifyEnabled: true });
    const { id } = await createInquiry();
    const before = await version(id);

    const results = await Promise.allSettled([inquiryNotification.resend(id), inquiryNotification.resend(id)]);

    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await version(id)).toBe(before);
    fetchMock.mockRejectedValue(new Error("offline"));
    await inquiryNotification.notify(id);
    expect((await prisma.contactInquiry.findUniqueOrThrow({ where: { id } })).notifyStatus).toBe("SENT");
  });

  it("兩個相反順序的排序同時進行不會死鎖", async () => {
    await prisma.inquiryType.createMany({
      data: Array.from({ length: 30 }, (_, index) => ({ slug: `type-${index}`, name: `類型 ${index}`, sortOrder: index })),
    });
    const ids = (await inquiryTypes.list()).map((type) => type.id);

    for (let round = 0; round < 15; round++) {
      await Promise.all([inquiryTypes.reorder(ids), inquiryTypes.reorder([...ids].reverse())]);
    }
  }, 60_000);

  it("已有任何類型（含改過代稱或已刪除）時，seed 與 init-admin 都不再建立預設類型", async () => {
    await prisma.inquiryType.create({ data: { slug: "renamed-project", name: "接案合作" } });
    await prisma.inquiryType.create({ data: { slug: "lecture", name: "講課邀約", deletedAt: new Date() } });

    await createDefaultInquiryTypes(prisma);
    execFileSync("node", ["scripts/init-admin.js"], { cwd: root, env: { ...process.env, DATABASE_URL: resolveTestDatabaseUrl() } });

    expect((await prisma.inquiryType.findMany()).map((type) => type.slug).sort()).toEqual(["lecture", "renamed-project"]);
  });
});
