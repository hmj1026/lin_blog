import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const after = vi.hoisted(() => [] as Array<() => unknown>);
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => unknown) => after.push(task),
}));

const prisma = createTestPrismaClient();

vi.stubEnv("RECAPTCHA_SECRET_KEY", "integration-secret");
vi.stubEnv("NEXT_PUBLIC_RECAPTCHA_SITE_KEY", "integration-site-key");
vi.stubEnv("RECAPTCHA_ALLOWED_HOSTNAMES", "localhost");
vi.stubEnv("NEWSLETTER_CAPTCHA_TEST_DOUBLE", "1");
vi.stubEnv("CONTACT_RATE_LIMIT_MAX", "100");

const { POST } = await import("@/app/api/contact/route");
const { inquiryHandling, inquirySubmission, inquiryTypes } = await import("@/modules/inquiries");

let typeId: string;
const body = (submissionId: string) => ({
  submissionId, name: "王小明", email: "visitor@example.test", typeId, message: "想談合作", consent: true, captchaToken: "e2e-pass",
});
const post = (payload: unknown) => POST(new Request("http://localhost/api/contact", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
}));
const DAY = 24 * 60 * 60 * 1000;

describe("合作聯絡收件與保存（資料庫）", () => {
  beforeEach(async () => {
    await truncateAll(prisma);
    after.length = 0;
    await prisma.siteSetting.create({ data: { key: "default", showContact: true, showContactForm: true } });
    typeId = (await prisma.inquiryType.create({ data: { slug: "project", name: "接案合作", sortOrder: 10 } })).id;
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  });

  it("同一識別碼並行送出只保存一筆、只排一次通知，全部回覆成功", async () => {
    const id = "3f0c1d2e-1111-4222-8333-444455556666";

    const responses = await Promise.all(Array.from({ length: 5 }, () => post(body(id))));

    expect(responses.map((response) => response.status).sort()).toEqual([200, 200, 200, 200, 201]);
    expect(await prisma.contactInquiry.count()).toBe(1);
    expect(after).toHaveLength(1);
    const saved = await prisma.contactInquiry.findFirstOrThrow();
    expect(saved.expiresAt.getTime() - saved.createdAt.getTime()).toBe(180 * DAY);
    expect(saved.consentVersion).toBeTruthy();
  });

  it("類型改名、停用或刪除後，舊資料保留送出時的名稱，表單不再提供", async () => {
    await post(body("submission-type-0000001"));
    await inquiryTypes.update(typeId, { name: "新名稱", slug: "project", hint: "", enabled: false });
    expect((await inquirySubmission.availability()).types).toEqual([]);
    await inquiryTypes.remove(typeId);

    const [item] = (await inquiryHandling.list({})).items;
    expect(item.typeName).toBe("接案合作");
  });

  it("到期界線、軟刪除與永久清除，並記錄清除時間", async () => {
    const now = new Date();
    const base = { typeId, typeName: "接案合作", name: "n", email: "a@b.test", message: "m", consentVersion: "v" };
    await prisma.contactInquiry.createMany({
      data: [
        { ...base, submissionId: "due", expiresAt: now },
        { ...base, submissionId: "due-deleted", expiresAt: new Date(now.getTime() - DAY), deletedAt: now },
        { ...base, submissionId: "due-archived", expiresAt: new Date(now.getTime() - DAY), status: "ARCHIVED", note: "備註" },
        { ...base, submissionId: "keep", expiresAt: new Date(now.getTime() + DAY) },
      ],
    });
    expect((await inquiryHandling.list({})).total).toBe(1);
    expect((await inquiryHandling.list({ deleted: true })).total).toBe(0);

    expect(await inquiryHandling.purgeExpired(now)).toBe(3);

    expect((await prisma.contactInquiry.findMany()).map((row) => row.submissionId)).toEqual(["keep"]);
    expect(await inquiryHandling.lastPurgedAt()).toEqual(now);
  });

  it("退版寫入的已結案資料在詳情、篩選與匯出均視為封存，且禁止刪除", async () => {
    const base = { typeId, typeName: "接案合作", name: "小明", email: "a@b.test", message: "合作", consentVersion: "v", expiresAt: new Date(Date.now() + DAY) };
    await prisma.contactInquiry.createMany({
      data: [
        { ...base, submissionId: "legacy", status: "CLOSED" },
        { ...base, submissionId: "archive", status: "ARCHIVED" },
        { ...base, submissionId: "declined", status: "DECLINED" },
      ],
    });
    const filter = { status: "ARCHIVED" } as const;
    const { total, items } = await inquiryHandling.list(filter);
    expect(total).toBe(2);
    expect(items.map((item) => item.status)).toEqual(["ARCHIVED", "ARCHIVED"]);
    expect(await inquiryHandling.exportCount(filter)).toBe(2);
    const exported = [];
    for await (const row of inquiryHandling.exportRows(filter)) exported.push(row.status);
    expect(exported).toEqual(["ARCHIVED", "ARCHIVED"]);
    const { id } = await prisma.contactInquiry.findUniqueOrThrow({ where: { submissionId: "legacy" } });
    expect((await inquiryHandling.detail(id)).status).toBe("ARCHIVED");
    await expect(inquiryHandling.remove(id)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("解除封存") });
    expect((await inquiryHandling.detail(id)).deletedAt).toBeNull();
  });

  it("封存的資料不能刪除；匯出分批讀取不遺漏", async () => {
    const base = { typeId, typeName: "接案合作", name: "n", email: "a@b.test", message: "m", consentVersion: "v", expiresAt: new Date(Date.now() + DAY) };
    const createdAt = new Date();
    await prisma.contactInquiry.createMany({
      data: Array.from({ length: 405 }, (_, index) => ({ ...base, submissionId: `s-${index}`, createdAt })),
    });
    const [first] = (await inquiryHandling.list({})).items;
    const { updatedAt } = await inquiryHandling.detail(first.id);
    await inquiryHandling.update(first.id, { status: "ARCHIVED", updatedAt: updatedAt.toISOString() });

    await expect(inquiryHandling.remove(first.id)).rejects.toMatchObject({ status: 409 });
    const ids = new Set<string>();
    for await (const row of inquiryHandling.exportRows({})) ids.add(row.id);
    expect(ids.size).toBe(405);
  });
});
