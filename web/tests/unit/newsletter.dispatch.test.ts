import { describe, expect, it, vi } from "vitest";
import type { DeliveryJobRecord, DeliveryRuntime, DispatchClaim, NewsletterDeliveryRepository } from "@/modules/newsletter/application/delivery-ports";
import { createNewsletterDispatcher } from "@/modules/newsletter/application/dispatch";
import type { TransactionalEmailSendResult } from "@/modules/newsletter/application/ports";

const START = new Date("2026-09-10T12:00:00Z");
const EMPTY = { attempts: 0, accepted: 0, failed: 0, unknown: 0, skipped: 0, blocked: null };
const IDLE: DispatchClaim = { kind: "idle", reason: null };

/** 建立可寄送的領取結果；dispatcher 只轉交工作內容，不解讀它。 */
function ready(change: Partial<Extract<DispatchClaim, { kind: "ready" }>> = {}): DispatchClaim {
  return {
    kind: "ready", jobId: "job", idempotencyKey: "key", message: { to: "reader@example.test", subject: "s", html: "h", text: "t" },
    validUntil: new Date(START.getTime() + 3_600_000), reservedAt: START, previousJob: { id: "job" } as DeliveryJobRecord, previousCredential: null, ...change,
  };
}

/** 以可控時鐘與依序的領取結果執行 dispatcher；序列用完後回傳 idle。 */
function stack(claims: DispatchClaim[], options: { start?: Date; claimCost?: number; acquired?: boolean; runtime?: null; send?: () => Promise<TransactionalEmailSendResult> } = {}) {
  let now = options.start ?? START;
  const advance = (ms: number) => { now = new Date(now.getTime() + ms); };
  const queue = [...claims];
  const repo = {
    acquireWorker: vi.fn(async () => options.acquired ?? true),
    startNext: vi.fn(async () => { advance(options.claimCost ?? 0); return queue.shift() ?? IDLE; }),
    abortUnsent: vi.fn(async () => {}), finishAttempt: vi.fn(async () => {}), releaseWorker: vi.fn(async () => {}),
    getStatus: vi.fn(async () => ({ counts: { QUEUED: 1 }, worker: null })),
  } satisfies NewsletterDeliveryRepository;
  const send = vi.fn(options.send ?? (async (): Promise<TransactionalEmailSendResult> => ({ status: "sent" })));
  const sleep = vi.fn(async (ms: number) => advance(ms));
  const runtime = { fingerprint: "configuration", sender: { send } } as unknown as DeliveryRuntime;
  const warn = vi.fn();
  const worker = createNewsletterDispatcher({
    warn, repo, now: () => now, createId: () => "owner", sleep, hashPayload: () => "hash", getRuntime: async () => options.runtime === null ? null : runtime,
  });
  return { worker, repo, send, sleep, warn };
}

describe("Newsletter dispatcher", () => {
  it("does nothing while another worker holds the lease", async () => {
    const { worker, repo } = stack([ready()], { acquired: false });
    expect(await worker.run()).toEqual({ ...EMPTY, blocked: "WORKER_BUSY" });
    expect(repo.startNext).not.toHaveBeenCalled();
    expect(repo.releaseWorker).not.toHaveBeenCalled();
  });

  it("releases the lease when delivery is not configured", async () => {
    const { worker, repo } = stack([ready()], { runtime: null });
    expect(await worker.run()).toEqual({ ...EMPTY, blocked: "CONFIGURATION_UNAVAILABLE" });
    expect(repo.releaseWorker).toHaveBeenCalledWith(expect.objectContaining({ owner: "owner", errorCode: null }));
  });

  it("counts every provider result and records each attempt", async () => {
    const results: TransactionalEmailSendResult[] = [{ status: "sent" }, { status: "failed", code: "INVALID_REQUEST" }, { status: "unknown", code: "PROVIDER_ERROR" }];
    const { worker, repo } = stack([ready(), { kind: "skipped" }, ready(), ready()], { send: async () => results.shift()! });
    expect(await worker.run()).toEqual({ attempts: 3, accepted: 1, failed: 1, unknown: 1, skipped: 1, blocked: null });
    expect(repo.finishAttempt).toHaveBeenCalledTimes(3);
  });

  it("treats a thrown send as unknown, never as a failure", async () => {
    const { worker, repo, warn } = stack([ready()], { send: async () => { throw new Error("socket closed"); } });
    expect(await worker.run()).toMatchObject({ attempts: 1, unknown: 1, failed: 0 });
    expect(repo.finishAttempt).toHaveBeenCalledWith(expect.objectContaining({ result: { status: "unknown", code: "TRANSPORT_ERROR" } }));
    expect(warn).toHaveBeenCalledWith("newsletter.dispatch.send_threw", { jobId: expect.any(String), error: "Error" });
  });

  it("reports why the queue is idle", async () => {
    expect((await stack([{ kind: "idle", reason: "DAILY_LIMIT" }]).worker.run()).blocked).toBe("DAILY_LIMIT");
  });

  it("stops at ten attempts per run", async () => {
    const { worker, send } = stack(Array.from({ length: 12 }, () => ready()));
    expect((await worker.run()).attempts).toBe(10);
    expect(send).toHaveBeenCalledTimes(10);
  });

  it("waits only when the wait fits in the run budget", async () => {
    const short = stack([{ kind: "wait", milliseconds: 1_000 }, ready()]);
    expect((await short.worker.run()).accepted).toBe(1);
    expect(short.sleep).toHaveBeenCalledWith(1_000);

    const long = stack([{ kind: "wait", milliseconds: 15_001 }, ready()]);
    expect(await long.worker.run()).toEqual(EMPTY);
    expect(long.sleep).not.toHaveBeenCalled();
  });

  it("stops claiming once a full timeout no longer fits", async () => {
    const { worker, repo } = stack(Array.from({ length: 5 }, (): DispatchClaim => ({ kind: "skipped" })), { claimCost: 8_000 });
    expect((await worker.run()).skipped).toBe(2);
    expect(repo.startNext).toHaveBeenCalledTimes(2);
  });

  it.each<[string, DispatchClaim, { start?: Date; claimCost?: number }]>([
    ["the run budget is spent", ready(), { claimCost: 15_001 }],
    ["the link is no longer valid", ready({ validUntil: START }), {}],
    ["the quota day changed", ready({ reservedAt: new Date("2026-09-10T23:59:59Z") }), { start: new Date("2026-09-10T23:59:59Z"), claimCost: 1_000 }],
  ])("returns the reservation without sending when %s", async (_label, claim, options) => {
    const { worker, repo, send } = stack([claim], options);
    expect(await worker.run()).toEqual({ ...EMPTY, blocked: "SEND_WINDOW_ENDED" });
    expect(repo.abortUnsent).toHaveBeenCalledWith(expect.objectContaining({ jobId: "job", previousJob: { id: "job" } }));
    expect(send).not.toHaveBeenCalled();
  });

  it("releases the lease with an error code when the repository fails", async () => {
    const { worker, repo } = stack([]);
    repo.startNext.mockRejectedValueOnce(new Error("database unavailable"));
    await expect(worker.run()).rejects.toThrow("database unavailable");
    expect(repo.releaseWorker).toHaveBeenCalledWith(expect.objectContaining({ errorCode: "WORKER_ERROR" }));
  });

  it("returns the aggregate status", async () => {
    expect(await stack([]).worker.getStatus()).toEqual({ counts: { QUEUED: 1 }, worker: null });
  });
});
