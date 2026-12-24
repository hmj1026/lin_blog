import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { newsletterIntegrationStack } from "./helpers/newsletter";
import { createTestPrismaClient, truncateAll, waitUntilBlocked } from "./helpers/db";
import { DELETE } from "@/app/api/admin/subscribers/[id]/route";
import { POST as exportRoute } from "@/app/api/admin/subscribers/export/route";
import { newsletterErasure, newsletterExport } from "@/modules/newsletter";
import { createSubscriptionErasure } from "@/modules/newsletter/application/subscription-erasure";
import { createSubscriptionErasureRepository } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-erasure.repository.prisma";
import { lockState } from "@/modules/newsletter/infrastructure/prisma/delivery-locks";
import { logger } from "@/lib/logger";

vi.mock("@/lib/auth", () => ({
  getSession: async () => ({ user: { id: "admin-1", roleId: "r1", permissions: ["admin:access", "subscribers:view", "subscribers:configure", "exports:download"] } }),
}));

const prisma = createTestPrismaClient();
const EMAIL = "erase.me@example.test";
const request = { email: EMAIL, sourceKey: "source", captchaToken: "ok" };

/** 開啟寄信並建立一筆待寄確認信的申請。 */
async function pendingSubscription(options: Parameters<typeof newsletterIntegrationStack>[0] = {}) {
  await prisma.siteSetting.upsert({ where: { key: "default" }, create: { key: "default", newsletterEmailEnabled: true }, update: {} });
  const stack = newsletterIntegrationStack(options);
  await stack.useCases.subscribe(request);
  const { id } = await prisma.newsletterSubscription.findUniqueOrThrow({ where: { email: EMAIL } });
  return { id, stack };
}

/** 持有指定的鎖，直到 `during` 啟動的操作都走到鎖的位置後才釋放。 */
async function whileHolding(lock: (tx: Prisma.TransactionClient) => Promise<unknown>, during: Array<() => Promise<unknown>>) {
  const operations: Promise<unknown>[] = [];
  await prisma.$transaction(async (tx) => {
    await lock(tx);
    for (const start of during) {
      operations.push(start());
      await waitUntilBlocked(tx, operations.length);
    }
  }, { timeout: 15_000 });
  return Promise.all(operations);
}

const erase = (id: string, extra: object = {}) => newsletterErasure.erase({ id, email: EMAIL, confirmedRequest: false, actorId: "admin-1", ...extra });

const removeByRoute = (id: string) => DELETE(new Request(`http://localhost/api/admin/subscribers/${id}`, {
  method: "DELETE", headers: { Origin: "http://localhost", "Content-Type": "application/json" }, body: JSON.stringify({ email: EMAIL }),
}), { params: Promise.resolve({ id }) });

const exportByRoute = (body: object) => exportRoute(new Request("http://localhost/api/admin/subscribers/export", {
  method: "POST", headers: { Origin: "http://localhost", "Content-Type": "application/json" }, body: JSON.stringify(body),
}));

describe("永久刪除訂閱者個資（資料庫）", () => {
  beforeEach(async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost");
    await truncateAll(prisma);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await prisma.$disconnect();
  });

  it("同一交易刪除訂閱、寄送工作與補寄名單，批次只留彙總，且不寫變更紀錄", async () => {
    const { id } = await pendingSubscription();
    await prisma.newsletterBackfillPreview.create({ data: {
      id: "preview", version: "v", cutoff: new Date(), expiresAt: new Date(Date.now() + 60_000), counts: {}, filters: {},
      members: { create: { subscriptionId: id, requestId: "round" } },
      batch: { create: { id: "batch", actorId: "a", lastActorId: "a", configurationFingerprint: "f", createdAt: new Date(), updatedAt: new Date(), progressAt: new Date() } },
    } });
    await prisma.newsletterDeliveryJob.updateMany({ where: { subscriptionId: id }, data: { batchId: "batch" } });

    expect(await erase(id)).toBe("erased");

    expect(await prisma.newsletterSubscription.count()).toBe(0);
    expect(await prisma.newsletterDeliveryJob.count()).toBe(0);
    expect(await prisma.newsletterBackfillPreviewMember.count()).toBe(0);
    expect((await prisma.newsletterBackfillBatch.findUniqueOrThrow({ where: { id: "batch" } })).archivedCounts).toEqual({ EXPIRED: 1 });
    expect(await prisma.contentRevision.count()).toBe(0);
  });

  it("既有的確認與管理連結失效，重新申請視為新的待確認申請", async () => {
    const { id, stack } = await pendingSubscription();
    await stack.worker.run();
    const token = new URL(stack.messages[0].message.text.match(/https:\/\/\S+/)![0]).hash.slice(1).split("=").at(-1)!;
    expect(await erase(id)).toBe("erased");

    expect(await stack.useCases.confirm({ token })).toEqual({ status: "invalid-or-expired" });

    await stack.useCases.subscribe(request);
    const again = await prisma.newsletterSubscription.findUniqueOrThrow({ where: { email: EMAIL } });
    expect(again).toMatchObject({ status: "PENDING", confirmedAt: null });
    expect(again.id).not.toBe(id);
    expect(await prisma.newsletterDeliveryJob.count({ where: { subscriptionId: again.id, purpose: "confirmation" } })).toBe(1);
  });

  it("Email 不符時拒絕；大小寫與前後空白視為相同", async () => {
    const { id } = await pendingSubscription();

    expect(await erase(id, { email: "someone@example.test" })).toBe("email-mismatch");
    expect(await prisma.newsletterSubscription.count()).toBe(1);
    expect(await erase(id, { email: " Erase.Me@Example.test " })).toBe("erased");
    expect(await erase(id)).toBe("not-found");
  });

  it("已取消的訂閱者需另外確認當事人已提出要求", async () => {
    const { id } = await pendingSubscription();
    await prisma.newsletterSubscription.update({ where: { id }, data: { status: "UNSUBSCRIBED" } });

    expect(await erase(id)).toBe("confirmation-required");
    expect(await prisma.newsletterSubscription.count()).toBe(1);
    expect(await erase(id, { confirmedRequest: true })).toBe("erased");
  });

  it("寄送中拒絕，寄送結束後可以刪除", async () => {
    let finish!: () => void;
    let notifyStarted!: () => void;
    const started = new Promise<void>((resolve) => { notifyStarted = resolve; });
    const paused = new Promise<void>((resolve) => { finish = resolve; });
    // lease 以工作的時鐘起算，刪除以實際時間判斷是否仍在寄送
    const { id, stack } = await pendingSubscription({ now: new Date(), send: async () => { notifyStarted(); await paused; return { status: "sent" }; } });
    const run = stack.worker.run();
    await started;
    try {
      expect(await erase(id)).toBe("sending");
      expect(await prisma.newsletterSubscription.count()).toBe(1);
      expect(await prisma.newsletterDeliveryJob.count()).toBe(1);
    } finally { finish(); await run; }

    expect(await erase(id)).toBe("erased");
  });

  it("與寄送工作同時進行：工作先取得鎖時，刪除等它轉為寄送中後拒絕", async () => {
    let finish!: () => void;
    const paused = new Promise<void>((resolve) => { finish = resolve; });
    const { id, stack } = await pendingSubscription({ now: new Date(), send: async () => { await paused; return { status: "sent" }; } });
    const { id: jobId } = await prisma.newsletterDeliveryJob.findFirstOrThrow();
    let run!: Promise<unknown>;
    let result!: Promise<string>;

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "NewsletterDeliveryJob" WHERE "id" = ${jobId} FOR UPDATE`;
      run = stack.worker.run();
      await waitUntilBlocked(tx, 1);
      result = erase(id);
      await waitUntilBlocked(tx, 2);
    }, { timeout: 15_000 });

    try {
      expect(await result).toBe("sending");
      expect(await prisma.newsletterSubscription.count()).toBe(1);
    } finally { finish(); await run; }
  });

  it("與寄送工作同時進行：刪除先取得鎖時，工作不再寄出", async () => {
    const { id, stack } = await pendingSubscription();

    const [erased, run] = await whileHolding(
      (tx) => tx.$queryRaw`SELECT "id" FROM "Subscriber" WHERE "id" = ${id} FOR UPDATE`,
      [() => erase(id), () => stack.worker.run()],
    );

    expect(erased).toBe("erased");
    expect(run).toMatchObject({ attempts: 0 });
    expect(stack.messages).toHaveLength(0);
  });

  it("持有全域寄送鎖時刪除會等待", async () => {
    const { id } = await pendingSubscription();

    expect(await whileHolding(lockState, [() => erase(id)])).toEqual(["erased"]);
  });

  it("刪除路由的回應、稽核與日誌都不含 Email", async () => {
    const spies = (["info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(logger, level));
    const { id } = await pendingSubscription();
    const send = (email: string) => DELETE(new Request(`http://localhost/api/admin/subscribers/${id}`, {
      method: "DELETE", headers: { Origin: "http://localhost", "Content-Type": "application/json" }, body: JSON.stringify({ email }),
    }), { params: Promise.resolve({ id }) });

    const rejected = await send("wrong@example.test");
    const accepted = await send(EMAIL);

    expect([rejected.status, accepted.status]).toEqual([400, 200]);
    const events = await prisma.auditEvent.findMany();
    expect(events).toEqual([expect.objectContaining({ actorId: "admin-1", action: "newsletter.subscription_erased", resourceId: id, summary: { affectedCount: 1 } })]);
    const exposed = JSON.stringify([await rejected.json(), await accepted.json(), events, spies.flatMap((spy) => spy.mock.calls)]);
    expect(exposed).not.toMatch(/@example\.test/);
  });

  it("稽核寫入失敗時不刪除任何資料，回報錯誤", async () => {
    const { id } = await pendingSubscription();
    await prisma.$executeRawUnsafe(`ALTER TABLE "AuditEvent" ADD CONSTRAINT "test_reject_erasure" CHECK ("action" <> 'newsletter.subscription_erased')`);
    try {
      const response = await removeByRoute(id);

      expect(response.status).toBe(500);
      expect(await response.text()).not.toContain(EMAIL);
      expect(await prisma.newsletterSubscription.count()).toBe(1);
      expect(await prisma.newsletterDeliveryJob.count()).toBe(1);
      expect(await prisma.auditEvent.count()).toBe(0);
    } finally {
      await prisma.$executeRawUnsafe(`ALTER TABLE "AuditEvent" DROP CONSTRAINT "test_reject_erasure"`);
    }
  });

  it("等待其他作業超過 Prisma 預設的 5 秒仍能完成", async () => {
    const { id } = await pendingSubscription();
    let operation!: Promise<string>;

    await prisma.$transaction(async (tx) => {
      await lockState(tx);
      operation = erase(id);
      operation.catch(() => undefined);
      await waitUntilBlocked(tx);
      // 持鎖超過預設交易逾時；這裡要驗證的就是經過時間
      await new Promise((resolve) => setTimeout(resolve, 5_500));
    }, { timeout: 15_000 });

    expect(await operation).toBe("erased");
  }, 20_000);

  it("鎖等待逾時回報忙碌，資料完整保留", async () => {
    const { id } = await pendingSubscription();
    const impatient = createSubscriptionErasure({ repo: createSubscriptionErasureRepository({ lockTimeoutMs: 100 }) });
    let result: unknown;

    await prisma.$transaction(async (tx) => {
      await lockState(tx);
      result = await impatient.erase({ id, email: EMAIL, confirmedRequest: false, actorId: "admin-1" });
    }, { timeout: 15_000 });

    expect(result).toBe("busy");
    expect(await prisma.newsletterSubscription.count()).toBe(1);
    expect(await prisma.auditEvent.count()).toBe(0);
  });

  it("匯出寫入一筆稽核：操作者、狀態條件與筆數，不含搜尋字串", async () => {
    await pendingSubscription();

    const response = await exportByRoute({ status: "PENDING", q: "erase.me" });
    expect(await response.text()).toContain(EMAIL);

    const events = await prisma.auditEvent.findMany();
    expect(events).toEqual([expect.objectContaining({
      actorId: "admin-1", action: "newsletter.subscriptions_exported", resourceType: "newsletter-subscription",
      summary: { filterStatus: "PENDING", affectedCount: 1 },
    })]);
    expect(JSON.stringify(events)).not.toContain("erase.me");
  });

  it("匯出與名單使用相同的狀態與搜尋條件，逐批讀完", async () => {
    await prisma.newsletterSubscription.createMany({ data: Array.from({ length: 1201 }, (_, index) => ({
      id: `s${String(index).padStart(4, "0")}`, email: `bulk-${index}@example.test`, status: "CONFIRMED" as const,
      createdAt: new Date("2026-09-01T00:00:00Z"),
    })) });
    await prisma.newsletterSubscription.create({ data: { email: "other@example.test", status: "PENDING" } });
    const filter = { status: "CONFIRMED", search: "BULK-" } as const;

    const emails: string[] = [];
    for await (const item of newsletterExport.rows(filter)) emails.push(item.email);

    expect(new Set(emails).size).toBe(1201);
    expect(emails).toHaveLength(1201);
    expect(await newsletterExport.count(filter)).toBe(1201);
    const response = await exportByRoute({ status: "PENDING" });
    const csv = await response.text();
    expect(csv).toContain("other@example.test");
    expect(csv).not.toContain("bulk-");
  });
});
