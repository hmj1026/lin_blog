import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAINTENANCE_BATCH_SIZE,
  PENDING_SUBSCRIBER_RETENTION_DAYS,
  createMaintenanceOrchestrator,
} from "@/modules/maintenance/application/orchestrator";

describe("maintenance orchestrator", () => {
  const now = new Date("2026-09-05T12:00:00.000Z");
  const publishScheduledPosts = vi.fn(async () => ({ count: 2 }));
  const purgeExpiredAuditEvents = vi.fn(async () => 3);
  const purgeExpiredPending = vi.fn(async () => 4);
  const clearExpiredCredentials = vi.fn(async () => 5);
  const warn = vi.fn();

  beforeEach(() => vi.clearAllMocks());

  it("runs every bounded maintenance job with one shared injected clock", async () => {
    const orchestrator = createMaintenanceOrchestrator({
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
      requestedBefore: new Date("2026-08-06T12:00:00.000Z"),
      take: MAINTENANCE_BATCH_SIZE,
    });
    expect(clearExpiredCredentials).toHaveBeenCalledWith({
      expiredBefore: now,
      take: MAINTENANCE_BATCH_SIZE,
    });
    expect(PENDING_SUBSCRIBER_RETENTION_DAYS).toBe(30);
    expect(result).toEqual({
      counts: { published: 2, auditPurged: 3, pendingPurged: 4, credentialsCleared: 5 },
      failedJobs: [],
    });
  });

  it("isolates a failed job and continues all remaining work with aggregate-only output", async () => {
    publishScheduledPosts.mockRejectedValueOnce(new Error("contains internal details"));
    const orchestrator = createMaintenanceOrchestrator({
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
      counts: { published: 0, auditPurged: 3, pendingPurged: 4, credentialsCleared: 5 },
      failedJobs: ["scheduled-posts"],
    });
    expect(JSON.stringify(result)).not.toContain("internal details");
    expect(warn).toHaveBeenCalledWith("maintenance.job_failure", { job: "scheduled-posts" });
  });
});
