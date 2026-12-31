import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { inquiryHandling } from "@/modules/inquiries";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const DAY = 24 * 60 * 60 * 1000;

describe("儀表板未讀聯絡（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("排除已刪除與到期資料，與未讀清單筆數一致，狀態更新後重新計算", async () => {
    const { id: typeId } = await prisma.inquiryType.create({ data: { slug: "project", name: "接案合作" } });
    const base = { typeId, typeName: "接案合作", name: "n", email: "a@b.test", message: "m", consentVersion: "v", expiresAt: new Date(Date.now() + DAY) };
    await prisma.contactInquiry.createMany({
      data: [
        { ...base, submissionId: "older", createdAt: new Date(Date.now() - DAY) },
        { ...base, submissionId: "newer" },
        { ...base, submissionId: "read", status: "READ" },
        { ...base, submissionId: "deleted", deletedAt: new Date() },
        { ...base, submissionId: "expired", expiresAt: new Date(Date.now() - 1) },
      ],
    });
    const newer = await prisma.contactInquiry.findFirstOrThrow({ where: { submissionId: "newer" } });

    const summary = await inquiryHandling.unreadSummary();

    expect(summary.total).toBe(2);
    expect(summary.total).toBe((await inquiryHandling.list({ status: "UNREAD" })).total);
    expect(await inquiryHandling.unreadCount()).toBe(summary.total);
    expect(summary.latest[0]).toEqual({ id: newer.id, typeName: "接案合作", createdAt: newer.createdAt });
    await inquiryHandling.update(newer.id, { markRead: true, updatedAt: newer.updatedAt.toISOString() });
    expect((await inquiryHandling.unreadSummary()).total).toBe(1);
  });
});
