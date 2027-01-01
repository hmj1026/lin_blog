import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAINTENANCE_BATCH_SIZE,
  createMaintenanceOrchestrator,
} from "@/modules/maintenance/application/orchestrator";

describe("maintenance orchestrator", () => {
  const now = new Date("2026-09-05T12:00:00.000Z");
  const published = [
    { id: "post-1", slug: "first-post", publishedAt: new Date("2026-09-05T10:00:00.000Z") },
    { id: "post-2", slug: "second-post", publishedAt: new Date("2026-09-05T11:00:00.000Z") },
  ];
  const publishScheduledPosts = vi.fn(async () => ({ count: 2, published }));
  const purgeExpiredAuditEvents = vi.fn(async () => 3);
  const purgeExpiredPending = vi.fn(async () => 4);
  const clearExpiredCredentials = vi.fn(async () => 5);
  const warn = vi.fn();
  const purgeExpiredInquiries = vi.fn(async () => 0);
  const newsletterJobs = {
    purgeExpiredInquiries,
    purgeNewsletterDeliveryMetadata: async () => 0,
    purgeNewsletterPreviews: async () => 0,
    dispatchNewsletter: async () => ({ accepted: 0 }),
  };

  beforeEach(() => vi.clearAllMocks());

  it("以同一時鐘清除到期聯絡；清除失敗不影響其他工作", async () => {
    const deps = { ...newsletterJobs, publishScheduledPosts, purgeExpiredAuditEvents, purgeExpiredPending, clearExpiredCredentials, now: () => now, warn };
    expect((await createMaintenanceOrchestrator(deps).run()).failedJobs).toEqual([]);
    expect(purgeExpiredInquiries).toHaveBeenCalledWith(now);

    purgeExpiredInquiries.mockRejectedValueOnce(new Error("visitor@example.test"));
    const result = await createMaintenanceOrchestrator(deps).run();

    expect(result.failedJobs).toEqual(["inquiry-retention"]);
    expect(result.counts).toMatchObject({ published: 2, auditPurged: 3, pendingPurged: 4, credentialsCleared: 5 });
    expect(warn).toHaveBeenCalledWith("maintenance.job_failure", { job: "inquiry-retention" });
    expect(JSON.stringify([result, warn.mock.calls])).not.toContain("visitor@example.test");
  });

  it("未確認訂閱清除失敗不影響排程發布", async () => {
    purgeExpiredPending.mockRejectedValueOnce(new Error("database unavailable"));
    const result = await createMaintenanceOrchestrator({
      ...newsletterJobs, publishScheduledPosts, purgeExpiredAuditEvents, purgeExpiredPending, clearExpiredCredentials, now: () => now, warn,
    }).run();
    expect(result.counts.published).toBe(2);
    expect(result.failedJobs).toEqual(["newsletter-pending-retention"]);
  });

  it("isolates preview cleanup failures from publishing", async () => {
    const result = await createMaintenanceOrchestrator({ ...newsletterJobs, publishScheduledPosts, purgeExpiredAuditEvents, purgeExpiredPending, clearExpiredCredentials,
      purgeNewsletterPreviews: async () => { throw new Error("preview cleanup failure"); }, now: () => now, warn,
    }).run();
    expect(result.counts.published).toBe(2);
    expect(result.failedJobs).toContain("newsletter-preview-retention");
  });

  it("isolates delivery failures from scheduled publishing and retention", async () => {
    const result = await createMaintenanceOrchestrator({ ...newsletterJobs,
      publishScheduledPosts, purgeExpiredAuditEvents, purgeExpiredPending, clearExpiredCredentials,
      dispatchNewsletter: async () => { throw new Error("provider secret"); }, now: () => now, warn,
    }).run();
    expect(result.counts.published).toBe(2);
    expect(result.failedJobs).toContain("newsletter-delivery");
    expect(JSON.stringify(result)).not.toContain("provider secret");
  });

  it("runs every bounded maintenance job with one shared injected clock", async () => {
    const orchestrator = createMaintenanceOrchestrator({ ...newsletterJobs,
      publishScheduledPosts,
      purgeExpiredAuditEvents,
      purgeExpiredPending,
      clearExpiredCredentials,
      now: () => now,
      warn,
    });

    const result = await orchestrator.run();

    expect(publishScheduledPosts).toHaveBeenCalledWith(now);
    expect(purgeExpiredAuditEvents).toHaveBeenCalledWith(now);
    expect(purgeExpiredPending).toHaveBeenCalledWith({
      now,
      take: MAINTENANCE_BATCH_SIZE,
    });
    expect(clearExpiredCredentials).toHaveBeenCalledWith({
      expiredBefore: now,
      take: MAINTENANCE_BATCH_SIZE,
    });
    expect(result).toEqual({
      published,
      counts: { published: 2, auditPurged: 3, pendingPurged: 4, credentialsCleared: 5, deliveryPurged: 0, previewsPurged: 0, deliveryAccepted: 0 },
      failedJobs: [],
    });
  });

  it("isolates a failed job and continues all remaining work with aggregate-only output", async () => {
    publishScheduledPosts.mockRejectedValueOnce(new Error("contains internal details"));
    const orchestrator = createMaintenanceOrchestrator({ ...newsletterJobs,
      publishScheduledPosts,
      purgeExpiredAuditEvents,
      purgeExpiredPending,
      clearExpiredCredentials,
      now: () => now,
      warn,
    });

    const result = await orchestrator.run();

    expect(purgeExpiredAuditEvents).toHaveBeenCalledTimes(1);
    expect(purgeExpiredPending).toHaveBeenCalledTimes(1);
    expect(clearExpiredCredentials).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      published: [],
      counts: { published: 0, auditPurged: 3, pendingPurged: 4, credentialsCleared: 5, deliveryPurged: 0, previewsPurged: 0, deliveryAccepted: 0 },
      failedJobs: ["scheduled-posts"],
    });
    expect(JSON.stringify(result)).not.toContain("internal details");
    expect(warn).toHaveBeenCalledWith("maintenance.job_failure", { job: "scheduled-posts" });
  });
});
