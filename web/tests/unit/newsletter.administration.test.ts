import { describe, expect, it, vi } from "vitest";
import {
  createNewsletterAdministration, isRecentNewsletterTest, NewsletterConfigurationUnavailable,
  type NewsletterAdministrationRepository, type NewsletterConfigurationStatus,
} from "@/modules/newsletter/application/administration";

const NOW = new Date("2026-09-10T12:00:00Z");
const DAY = 86_400_000;
const at = (offset: number) => new Date(NOW.getTime() + offset);
const READY: NewsletterConfigurationStatus = { emailEnabled: true, missingKeys: [], fingerprint: "configuration" };
const UNAVAILABLE: Array<[string, Partial<NewsletterConfigurationStatus>]> = [
  ["email is disabled", { emailEnabled: false }], ["a setting is missing", { missingKeys: ["RESEND_API_KEY"] }], ["there is no fingerprint", { fingerprint: null }],
];

/** 以指定設定與最近成功測試時間建立管理操作。 */
function stack(config: Partial<NewsletterConfigurationStatus> = {}, acceptedAt: Date | null = at(-1)) {
  const quota = { dailyUsed: 1, monthlyUsed: 2, dailyLimit: 80, monthlyLimit: 2400, backfillDailyLimit: 60, nextDay: at(DAY), nextMonth: at(DAY) };
  const repo = {
    getBudgetUsage: vi.fn(async () => quota),
    enqueueTest: vi.fn(async (input: { id: string; now: Date }) => ({ id: input.id, status: "QUEUED", requestedAt: input.now, acceptedAt: null, errorCode: null })),
    getTestEvidence: vi.fn(async () => ({ latest: null, acceptedAt })),
  } satisfies NewsletterAdministrationRepository;
  const administration = createNewsletterAdministration({ repo, now: () => NOW, createId: () => "test-job", getConfiguration: async () => ({ ...READY, ...config }) });
  return { administration, repo, quota };
}

describe("Newsletter administration", () => {
  it.each([[null, false], [NOW, true], [at(1 - DAY), true], [at(-DAY), false], [at(1), false]])("treats a test accepted at %s as recent: %s", (acceptedAt, expected) => {
    expect(isRecentNewsletterTest(acceptedAt, NOW)).toBe(expected);
  });

  it("authorizes a batch with the tested configuration", async () => {
    const { administration, repo } = stack();
    expect(await administration.authorizeBatch()).toBe("configuration");
    expect(repo.getTestEvidence).toHaveBeenCalledWith("configuration");
  });

  it("refuses a batch without a recent accepted test", async () => {
    await expect(stack({}, at(-DAY)).administration.authorizeBatch()).rejects.toBeInstanceOf(NewsletterConfigurationUnavailable);
  });

  it("queues a test for the current configuration", async () => {
    const { administration, repo } = stack();
    expect(await administration.requestTest()).toMatchObject({ id: "test-job", status: "QUEUED" });
    expect(repo.enqueueTest).toHaveBeenCalledWith({ id: "test-job", now: NOW, fingerprint: "configuration" });
  });

  it.each(UNAVAILABLE)("is not ready when %s", async (_label, config) => {
    const { administration, repo } = stack(config);
    await expect(administration.authorizeBatch()).rejects.toBeInstanceOf(NewsletterConfigurationUnavailable);
    await expect(administration.requestTest()).rejects.toBeInstanceOf(NewsletterConfigurationUnavailable);
    expect((await administration.getStatus()).ready).toBe(false);
    expect(repo.enqueueTest).not.toHaveBeenCalled();
  });

  it("reports readiness without exposing the fingerprint", async () => {
    const { administration, quota } = stack();
    expect(await administration.getStatus()).toEqual({ emailEnabled: true, missingKeys: [], quota, ready: true, latestTest: null, lastAcceptedAt: at(-1) });
  });
});
