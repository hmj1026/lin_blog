import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/env", () => ({ env: { CRON_SECRET: "test-cron-secret" } }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }));
vi.mock("@/modules/maintenance", () => ({
  maintenanceOrchestrator: {
    run: vi.fn().mockResolvedValue({
      counts: { published: 0, auditPurged: 0, pendingPurged: 0, credentialsCleared: 0, deliveryPurged: 0, previewsPurged: 0, deliveryAccepted: 0 },
      published: [],
      failedJobs: [],
    }),
  },
}));

import { GET, POST } from "@/app/api/cron/publish-scheduled/route";
import { env } from "@/env";
import { maintenanceOrchestrator } from "@/modules/maintenance";

function req(auth?: string) {
  const headers = new Headers();
  if (auth) headers.set("authorization", auth);
  return new Request("http://localhost/api/cron/publish-scheduled", { headers }) as any;
}

describe("cron publish-scheduled auth (fail-closed)", () => {
  beforeEach(() => {
    (env as any).CRON_SECRET = "test-cron-secret";
  });

  it("rejects with 500 when CRON_SECRET is not configured", async () => {
    (env as any).CRON_SECRET = "";
    const res = await GET(req("Bearer whatever"));
    expect(res.status).toBe(500);
  });

  it("rejects with 401 when Authorization header does not match", async () => {
    const res = await GET(req("Bearer wrong"));
    expect(res.status).toBe(401);
  });

  it("accepts when Authorization header matches", async () => {
    const res = await GET(req("Bearer test-cron-secret"));
    expect(res.status).toBe(200);
  });

  it("POST enforces the same fail-closed auth (401 on mismatch)", async () => {
    const res = await POST(req("Bearer wrong"));
    expect(res.status).toBe(401);
  });

  it("POST accepts when Authorization header matches", async () => {
    const res = await POST(req("Bearer test-cron-secret"));
    expect(res.status).toBe(200);
  });
});

describe("cron maintenance execution", () => {
  beforeEach(() => {
    (env as any).CRON_SECRET = "test-cron-secret";
    vi.mocked(maintenanceOrchestrator.run).mockReset();
    vi.mocked(maintenanceOrchestrator.run).mockResolvedValue({
      counts: { published: 0, auditPurged: 0, pendingPurged: 0, credentialsCleared: 0, deliveryPurged: 0, previewsPurged: 0, deliveryAccepted: 0 },
      published: [],
      failedJobs: [],
    });
  });

  it("returns aggregate counts for all maintenance jobs", async () => {
    vi.mocked(maintenanceOrchestrator.run).mockResolvedValueOnce({
      counts: { published: 2, auditPurged: 3, pendingPurged: 4, credentialsCleared: 5, deliveryPurged: 0, previewsPurged: 0, deliveryAccepted: 0 },
      published: [
        { id: "post-1", slug: "first-post", publishedAt: new Date("2026-09-05T12:00:00.000Z") },
        { id: "post-2", slug: "second-post", publishedAt: new Date("2026-09-05T12:05:00.000Z") },
      ],
      failedJobs: [],
    });

    const res = await GET(req("Bearer test-cron-secret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.maintenance).toEqual({
      published: 2,
      auditPurged: 3,
      pendingPurged: 4,
      credentialsCleared: 5, deliveryPurged: 0, previewsPurged: 0, deliveryAccepted: 0,
    });
    expect(body.failedJobs).toEqual([]);
    expect(body.published).toEqual([
      { id: "post-1", slug: "first-post", scheduledAt: "2026-09-05T12:00:00.000Z" },
      { id: "post-2", slug: "second-post", scheduledAt: "2026-09-05T12:05:00.000Z" },
    ]);
  });

  it("每次授權執行都呼叫單一 maintenance orchestrator", async () => {
    const res = await GET(req("Bearer test-cron-secret"));
    expect(res.status).toBe(200);
    expect(maintenanceOrchestrator.run).toHaveBeenCalledTimes(1);
  });

  it("reports isolated job failures without exposing error details", async () => {
    vi.mocked(maintenanceOrchestrator.run).mockResolvedValueOnce({
      counts: { published: 0, auditPurged: 1, pendingPurged: 2, credentialsCleared: 3, deliveryPurged: 0, previewsPurged: 0, deliveryAccepted: 0 },
      published: [],
      failedJobs: ["scheduled-posts"],
    });

    const res = await GET(req("Bearer test-cron-secret"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.failedJobs).toEqual(["scheduled-posts"]);
    expect(JSON.stringify(body)).not.toContain("error");
  });
});
