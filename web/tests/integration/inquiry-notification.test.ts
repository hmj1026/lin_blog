import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as publicSettings } from "@/app/api/site-settings/route";
import { inquiryNotification, inquirySettings } from "@/modules/inquiries";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const fetchMock = vi.fn();

async function createInquiry() {
  const { id: typeId } = await prisma.inquiryType.create({ data: { slug: "project", name: "接案合作" } });
  return prisma.contactInquiry.create({
    data: {
      typeId, typeName: "接案合作", submissionId: "notify", name: "王小明", email: "visitor@example.test",
      message: "想談合作", consentVersion: "v", expiresAt: new Date(Date.now() + 1000 * 60),
    },
  });
}
const statusOf = async (id: string) => (await prisma.contactInquiry.findUniqueOrThrow({ where: { id } })).notifyStatus;

describe("合作聯絡通知（資料庫）", () => {
  beforeEach(async () => {
    await truncateAll(prisma);
    fetchMock.mockReset().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("RESEND_API_KEY", "re_integration");
    vi.stubEnv("NEWSLETTER_FROM_EMAIL", "Blog <news@example.test>");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://blog.example.test");
    await prisma.siteSetting.create({ data: { key: "default" } });
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await prisma.$disconnect();
  });

  it("管理通知信箱不出現在公開的站點設定回應", async () => {
    await inquirySettings.update({ inquiryNotifyEmail: "private-owner@example.test", inquiryNotifyEnabled: true });

    const body = await (await publicSettings()).text();

    expect(body).not.toContain("private-owner@example.test");
    expect(body).not.toContain("inquiryNotify");
  });

  it("與電子報寄信開關互不影響", async () => {
    await inquirySettings.update({ inquiryNotifyEmail: "owner@example.test", inquiryNotifyEnabled: true });
    expect((await siteSettingsUseCases.getNewsletterSettings()).newsletterEmailEnabled).toBe(false);
    const { id } = await createInquiry();

    await inquiryNotification.notify(id);

    expect(await statusOf(id)).toBe("SENT");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).to).toEqual(["owner@example.test"]);
    await siteSettingsUseCases.updateNewsletterSettings({ newsletterEmailEnabled: true });
    expect((await inquirySettings.get()).inquiryNotifyEnabled).toBe(true);
  });

  it("信箱留空時不寄送，也不改寄公開聯絡 Email", async () => {
    await prisma.siteSetting.update({ where: { key: "default" }, data: { contactEmail: "public@example.test" } });
    await inquirySettings.update({ inquiryNotifyEnabled: true });
    const { id } = await createInquiry();

    await inquiryNotification.notify(id);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await statusOf(id)).toBe("DISABLED");
  });

  it("寄送失敗時資料保留並記為失敗", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    await inquirySettings.update({ inquiryNotifyEmail: "owner@example.test", inquiryNotifyEnabled: true });
    const { id } = await createInquiry();

    await inquiryNotification.notify(id);

    expect(await statusOf(id)).toBe("FAILED");
  });
});
