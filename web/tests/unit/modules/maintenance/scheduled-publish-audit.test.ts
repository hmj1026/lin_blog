import { beforeEach, expect, it, vi } from "vitest";
import { writeAuditEventSafely } from "@/lib/server/audit-write";
import { maintenanceOrchestrator } from "@/modules/maintenance";
import { postsUseCases } from "@/modules/posts";

vi.mock("@/lib/server/audit-write", () => ({ writeAuditEventSafely: vi.fn() }));
vi.mock("@/modules/audit", () => ({ SYSTEM_ACTOR_ID: "system", auditUseCases: { purgeExpiredAuditEvents: async () => 0 } }));
vi.mock("@/modules/inquiries", () => ({ inquiryHandling: { purgeExpired: async () => 0 } }));
vi.mock("@/modules/newsletter", () => ({
  newsletterUseCases: { purgeExpiredPending: async () => 0, clearExpiredCredentials: async () => 0 },
  newsletterDeliveryUseCases: { run: async () => ({ accepted: 0 }) },
  newsletterRecovery: { purgeCompleted: async () => 0 },
  newsletterBackfillPreview: { purgeExpired: async () => 0 },
}));
vi.mock("@/modules/posts", () => ({ postsUseCases: { publishScheduledPosts: vi.fn() } }));

beforeEach(() => vi.clearAllMocks());

it("排程發布逐篇以系統為操作者留下紀錄；紀錄失敗不影響發布結果", async () => {
  vi.mocked(writeAuditEventSafely).mockResolvedValue(false);
  const published = [{ id: "p1", slug: "a", publishedAt: null, type: "ARTICLE" as const }, { id: "p2", slug: "b", publishedAt: null, type: "CASE" as const }];
  vi.mocked(postsUseCases.publishScheduledPosts).mockResolvedValue({ count: 2, published });

  expect(await maintenanceOrchestrator.run()).toMatchObject({ published, failedJobs: [] });

  expect(vi.mocked(writeAuditEventSafely).mock.calls).toEqual([["p1", "ARTICLE"], ["p2", "CASE"]].map(([resourceId, scope]) => [{
    actorId: "system", action: "post.published", resourceType: "post", resourceId,
    summary: { scope, fromStatus: "SCHEDULED", toStatus: "PUBLISHED" },
  }]));
});
