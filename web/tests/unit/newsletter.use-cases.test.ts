import { Buffer } from "node:buffer";
import { describe, expect, it, vi } from "vitest";
import { createNewsletterUseCases } from "@/modules/newsletter/application/use-cases";
import { NEWSLETTER_CONSENT_NOTICE_VERSION, type SubscriberStatus } from "@/modules/newsletter/domain";
import {
  createNewsletterCredentialService,
  type NewsletterCredential,
  type NewsletterCredentialPurpose,
} from "@/modules/newsletter/infrastructure/credentials/newsletter-credential";

const NOW = new Date("2026-09-05T12:00:00.000Z");
const SECRET = "test-secret-with-at-least-32-characters";

type LifecycleRecord = {
  request?: import("@/modules/newsletter/application/ports").SubscriptionRequest | null;
  id: string;
  name: string | null;
  email: string;
  status: SubscriberStatus;
  createdAt: Date;
  requestedAt: Date;
  confirmedAt: Date | null;
  lastUnsubscribedAt: Date | null;
  consentNoticeVersion: string;
  confirmationCredential: NewsletterCredential | null;
  managementCredential: NewsletterCredential | null;
};

type Mutation<T> = { record: LifecycleRecord; result: T; deliveryRequest?: { purpose: string; requestedAt: Date } };

function credentialService(now: Date, nonces: readonly number[] = [7]) {
  let index = 0;
  return createNewsletterCredentialService({
    secret: SECRET,
    now: () => now,
    randomBytes: () => Buffer.alloc(32, nonces[index++] ?? nonces.at(-1) ?? 7),
  });
}

function record(status: SubscriberStatus, overrides: Partial<LifecycleRecord> = {}): LifecycleRecord {
  return {
    id: "subscriber-1",
    name: status === "CONFIRMED" ? "Reader" : null,
    email: "reader@example.com",
    status,
    createdAt: new Date("2026-08-01T00:00:00.000Z"),
    requestedAt: new Date("2026-09-01T00:00:00.000Z"),
    confirmedAt: status === "CONFIRMED" ? new Date("2026-09-02T00:00:00.000Z") : null,
    lastUnsubscribedAt: status === "UNSUBSCRIBED" ? new Date("2026-09-03T00:00:00.000Z") : null,
    consentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
    confirmationCredential: null,
    managementCredential: null,
    ...overrides,
  };
}

function createTransactionRepository(initial: LifecycleRecord | null, events: string[]) {
  let current = initial;
  const deliveryRequests: { purpose: string; requestedAt: Date }[] = [];

  return {
    deliveryRequests,
    get current() {
      return current;
    },
    async transactByEmail<T>(input: {
      email: string;
      createId: string;
      mutate: (existing: LifecycleRecord | null) => Mutation<T>;
    }): Promise<T> {
      events.push("repository");
      const mutation = input.mutate(current?.email === input.email ? current : null);
      current = mutation.record;
      if (mutation.deliveryRequest) deliveryRequests.push(mutation.deliveryRequest);
      return mutation.result;
    },
    async transactExistingByEmail<T>(input: {
      email: string;
      mutate: (existing: LifecycleRecord) => Mutation<T>;
    }): Promise<T | null> {
      events.push("repository");
      if (!current || current.email !== input.email) return null;
      const mutation = input.mutate(current);
      current = mutation.record;
      if (mutation.deliveryRequest) deliveryRequests.push(mutation.deliveryRequest);
      return mutation.result;
    },
    async transactByCredential<T>(input: {
      purpose: NewsletterCredentialPurpose;
      tokenHash: string;
      mutate: (existing: LifecycleRecord) => Mutation<T>;
    }): Promise<T | null> {
      events.push("repository");
      if (!current) return null;
      const credential =
        input.purpose === "confirmation" ? current.confirmationCredential : current.managementCredential;
      if (!credential || credential.tokenHash !== input.tokenHash) return null;
      const mutation = input.mutate(current);
      current = mutation.record;
      if (mutation.deliveryRequest) deliveryRequests.push(mutation.deliveryRequest);
      return mutation.result;
    },
  };
}

function setup(options: {
  initial?: LifecycleRecord | null;
  now?: Date;
  rateLimit?: { allowed: true } | { allowed: false; retryAfterSeconds: number };
  captcha?: { ok: true } | { ok: false; reason: "invalid-token" | "not-configured" };
  available?: boolean;
  emailAvailable?: boolean;
  retentionDays?: number;
  nonces?: readonly number[];
  listRepo?: Record<string, unknown>;
  retentionRepo?: import("@/modules/newsletter/application/ports").SubscriberRetentionRepository;
  deliveryReady?: boolean;
} = {}) {
  const events: string[] = [];
  const now = options.now ?? NOW;
  const repository = createTransactionRepository(options.initial ?? null, events);
  const credentials = credentialService(now, options.nonces);
  const useCases = createNewsletterUseCases({
    writeRepo: repository as never,
    captchaVerifier: {
      async verify() {
        events.push("captcha");
        return options.captcha ?? { ok: true };
      },
    },
    rateLimiter: {
      async check() {
        events.push("rate-limit");
        return options.rateLimit ?? { allowed: true };
      },
    },
    listRepo: options.listRepo as never,
    retentionRepo: options.retentionRepo,
    isDeliveryReady: async () => options.deliveryReady ?? false,
    credentialService: credentials,
    now: () => now,
    createId: () => "subscriber-new",
    async getAcquisitionConfig() {
      events.push("availability");
      return options.available === false
        ? null
        : options.emailAvailable === false
          ? { delivery: null, deferredRetentionDays: options.retentionDays ?? 180 }
          : { delivery: { siteUrl: "https://example.com", privacyEmail: "privacy@example.com" } };
    },
  } as never);
  return { useCases, repository, events, credentials };
}

const REQUEST = {
  email: " Reader@Example.com ",
  captchaToken: "captcha-token",
  sourceKey: "source-hash",
  hostname: "example.com",
};

describe("Newsletter subscribe use case", () => {
  it("persists online acquisition without preparing a token before dispatch", async () => {
    const { useCases, credentials, repository } = setup();
    const prepare = vi.spyOn(credentials, "prepareDelivery");
    await useCases.subscribe(REQUEST);
    expect(prepare).not.toHaveBeenCalled();
    expect(repository.current?.confirmationCredential).toBeNull();
  });
  it.each([30, 180, 365])("snapshots the current %s-day policy without extending repeated submissions", async (days) => {
    const first = setup({ emailAvailable: false, retentionDays: days });
    await first.useCases.subscribe({ ...REQUEST, retentionDays: days });
    expect(first.repository.current?.request?.expiresAt).toEqual(new Date(NOW.getTime() + days * 86_400_000));
    const second = setup({ initial: first.repository.current, emailAvailable: false, retentionDays: 365, now: new Date(NOW.getTime() + 86_400_000) });
    await second.useCases.subscribe(REQUEST);
    expect(second.repository.current?.request).toEqual(first.repository.current?.request);
  });

  it("does not exceed the policy shown in a form rendered before a longer setting", async () => {
    const { useCases, repository } = setup({ emailAvailable: false, retentionDays: 365 });
    await useCases.subscribe({ ...REQUEST, retentionDays: 180 });
    expect(repository.current?.request?.retentionDays).toBe(180);
  });

  it("preserves the 180-day promise of a pre-upgrade form without a retention field", async () => {
    const { useCases, repository } = setup({ emailAvailable: false, retentionDays: 365 });
    await useCases.subscribe(REQUEST);
    expect(repository.current?.request?.retentionDays).toBe(180);
  });
  it("does not renew an expired request while waiting for retention cleanup", async () => {
    const { useCases, repository } = setup({ initial: record("PENDING", { requestedAt: new Date("2026-08-01T00:00:00Z") }) });
    expect(await useCases.subscribe(REQUEST)).toEqual({ status: "accepted" });
    expect(repository.current?.requestedAt).toEqual(new Date("2026-08-01T00:00:00Z"));
  });

  it("records renewed deferred notice on a legacy pending round without extending its deadline", async () => {
    const { useCases, repository } = setup({ initial: record("PENDING"), emailAvailable: false });
    await useCases.subscribe(REQUEST);
    expect(repository.current?.request).toMatchObject({
      source: "DEFERRED", noticeVersion: "2026-09-05-deferred-v1", retentionDays: 30,
      expiresAt: new Date("2026-10-01T00:00:00Z"),
    });
  });

  it("locks a server-owned deferred request to its 180-day deadline", async () => {
    const { useCases, repository } = setup({ emailAvailable: false });
    await useCases.subscribe(REQUEST);
    expect(repository.current?.request).toEqual({
      id: "subscriber-new",
      initialDeliveryId: null,
      source: "DEFERRED",
      noticeVersion: "2026-09-05-deferred-v1",
      retentionDays: 180,
      expiresAt: new Date("2027-03-04T12:00:00.000Z"),
      firstAcceptedAt: null,
    });
  });

  it("collects a pending request without signing a credential when email is unavailable", async () => {
    const { useCases, repository, credentials } = setup({ emailAvailable: false });
    const signing = vi.spyOn(credentials, "prepareDelivery");

    expect(await useCases.subscribe(REQUEST)).toEqual({ status: "accepted" });
    expect(repository.current).toMatchObject({ status: "PENDING", confirmationCredential: null });
    expect(signing).not.toHaveBeenCalled();
  });

  it("runs input → rate limit → CAPTCHA → availability → persistence", async () => {
    const { useCases, events } = setup();

    await useCases.subscribe(REQUEST);

    expect(events).toEqual(["rate-limit", "captcha", "availability", "repository"]);
  });

  it("stops before dependencies when Email input is invalid", async () => {
    const { useCases, events } = setup();

    expect((await useCases.subscribe({ ...REQUEST, email: "invalid" })).status).toBe("invalid");
    expect(events).toEqual([]);
  });

  it("stops after rate limiting", async () => {
    const { useCases, events } = setup({ rateLimit: { allowed: false, retryAfterSeconds: 60 } });

    expect((await useCases.subscribe(REQUEST)).status).toBe("rate-limited");
    expect(events).toEqual(["rate-limit"]);
  });

  it("stops after CAPTCHA failure", async () => {
    const { useCases, events } = setup({ captcha: { ok: false, reason: "invalid-token" } });

    expect((await useCases.subscribe(REQUEST)).status).toBe("captcha-failed");
    expect(events).toEqual(["rate-limit", "captcha"]);
  });

  it("maps missing CAPTCHA configuration to uniform service unavailability", async () => {
    const { useCases, events } = setup({ captcha: { ok: false, reason: "not-configured" } });

    expect((await useCases.subscribe(REQUEST)).status).toBe("unavailable");
    expect(events).toEqual(["rate-limit", "captcha"]);
  });

  it("fails closed before persistence when acquisition is unavailable", async () => {
    const { useCases, events } = setup({ available: false });

    expect((await useCases.subscribe(REQUEST)).status).toBe("unavailable");
    expect(events).toEqual(["rate-limit", "captcha", "availability"]);
  });

  it.each([null, record("PENDING"), record("CONFIRMED"), record("UNSUBSCRIBED")])(
    "returns accepted for every current Email state",
    async (initial) => {
      const { useCases } = setup({ initial });

      expect((await useCases.subscribe(REQUEST)).status).toBe("accepted");
    }
  );

  it("does not deliver synchronously during credential cooldown", async () => {
    const issued = credentialService(NOW).issue({ purpose: "confirmation", subscriberId: "subscriber-1" });
    const { useCases, credentials } = setup({
      initial: record("PENDING", { confirmationCredential: issued.credential }),
    });
    const prepare = vi.spyOn(credentials, "prepareDelivery");

    expect(await useCases.subscribe(REQUEST)).toEqual({ status: "accepted" });
    expect(prepare).not.toHaveBeenCalled();
  });

  it("keeps the existing token unchanged while requesting dispatch after cooldown", async () => {
    const issuedAt = new Date(NOW.getTime() - 11 * 60 * 1000);
    const issued = credentialService(issuedAt).issue({ purpose: "confirmation", subscriberId: "subscriber-1" });
    const { useCases, repository } = setup({
      initial: record("PENDING", { confirmationCredential: issued.credential }),
    });

    const result = await useCases.subscribe(REQUEST);

    expect(result).toEqual({ status: "accepted" });
    expect(repository.current?.confirmationCredential).toEqual(issued.credential);
    expect(repository.deliveryRequests).toEqual([{ purpose: "confirmation", requestedAt: NOW }]);
  });

  it("defers expired token rotation to dispatch without extending requestedAt", async () => {
    const issuedAt = new Date(NOW.getTime() - 25 * 60 * 60 * 1000);
    const issued = credentialService(issuedAt).issue({ purpose: "confirmation", subscriberId: "subscriber-1" });
    const initial = record("PENDING", { confirmationCredential: issued.credential });
    const { useCases, repository } = setup({ initial, nonces: [8] });

    const result = await useCases.subscribe(REQUEST);

    expect(result).toEqual({ status: "accepted" });
    expect(repository.current?.confirmationCredential).toEqual(issued.credential);
    expect(repository.current?.requestedAt).toEqual(initial.requestedAt);
  });

  it("turns an unsubscribed record into pending while preserving suppression history", async () => {
    const initial = record("UNSUBSCRIBED");
    const { useCases, repository } = setup({ initial });

    await useCases.subscribe(REQUEST);

    expect(repository.current).toMatchObject({
      status: "PENDING",
      name: null,
      createdAt: initial.createdAt,
      lastUnsubscribedAt: initial.lastUnsubscribedAt,
      requestedAt: NOW,
    });
  });
});

describe("Newsletter confirmation use case", () => {
  it("rejects confirmation after the request deadline even if the token has not expired", async () => {
    const issued = credentialService(NOW).issue({ purpose: "confirmation", subscriberId: "subscriber-1" });
    const { useCases } = setup({ initial: record("PENDING", {
      requestedAt: new Date("2026-08-01T00:00:00Z"), confirmationCredential: issued.credential,
    }) });
    expect(await useCases.confirm({ token: issued.token })).toEqual({ status: "invalid-or-expired" });
  });
  it("confirms once with a valid token and optional normalized name", async () => {
    const issued = credentialService(NOW).issue({ purpose: "confirmation", subscriberId: "subscriber-1" });
    const { useCases, repository } = setup({
      initial: record("PENDING", { confirmationCredential: issued.credential }),
    });

    expect((await useCases.confirm({ token: issued.token, name: "  Reader  " })).status).toBe("confirmed");
    expect(repository.current).toMatchObject({ status: "CONFIRMED", name: "Reader", confirmedAt: NOW });
  });

  it("treats replay of the same valid confirmation token as idempotent success", async () => {
    const issued = credentialService(NOW).issue({ purpose: "confirmation", subscriberId: "subscriber-1" });
    const confirmedAt = new Date(NOW.getTime() - 1_000);
    const { useCases, repository } = setup({
      initial: record("CONFIRMED", { confirmationCredential: issued.credential, confirmedAt }),
    });

    expect((await useCases.confirm({ token: issued.token })).status).toBe("confirmed");
    expect(repository.current?.confirmedAt).toEqual(confirmedAt);
  });

  it("rejects expired, wrong-purpose, and stale confirmation credentials generically", async () => {
    const expiredAt = new Date(NOW.getTime() - 25 * 60 * 60 * 1000);
    const expired = credentialService(expiredAt).issue({ purpose: "confirmation", subscriberId: "subscriber-1" });
    const management = credentialService(NOW).issue({ purpose: "management", subscriberId: "subscriber-1" });
    const expiredSetup = setup({ initial: record("PENDING", { confirmationCredential: expired.credential }) });
    const wrongPurposeSetup = setup({
      initial: record("PENDING", { managementCredential: management.credential }),
    });
    const staleSetup = setup({
      initial: record("UNSUBSCRIBED", { confirmationCredential: credentialService(NOW).issue({
        purpose: "confirmation",
        subscriberId: "subscriber-1",
      }).credential }),
    });

    expect((await expiredSetup.useCases.confirm({ token: expired.token })).status).toBe("invalid-or-expired");
    expect((await wrongPurposeSetup.useCases.confirm({ token: management.token })).status).toBe("invalid-or-expired");
    const staleToken = staleSetup.credentials.reconstruct({
      purpose: "confirmation",
      subscriberId: "subscriber-1",
      credential: staleSetup.repository.current!.confirmationCredential!,
    });
    expect((await staleSetup.useCases.confirm({ token: staleToken })).status).toBe("invalid-or-expired");
  });

  it("rejects an overlong optional name before persistence", async () => {
    const { useCases, events } = setup();

    expect((await useCases.confirm({ token: "opaque", name: "a".repeat(101) })).status).toBe("invalid-input");
    expect(events).toEqual([]);
  });
});

describe("Newsletter management use cases", () => {
  it.each([null, record("PENDING"), record("CONFIRMED"), record("UNSUBSCRIBED")])("reports management unavailable for every Email when delivery is disabled", async (initial) => {
    const { useCases, events } = setup({ initial, emailAvailable: false });
    expect(await useCases.requestManagement(REQUEST)).toEqual({ status: "unavailable" });
    expect(events).not.toContain("repository");
  });
  it.each([null, record("PENDING"), record("UNSUBSCRIBED")])(
    "returns accepted without mail for a non-confirmed Email",
    async (initial) => {
      const { useCases, repository } = setup({ initial });

      expect(await useCases.requestManagement(REQUEST)).toEqual({ status: "accepted" });
      expect(repository.deliveryRequests).toEqual([]);
    }
  );

  it("queues management delivery without signing for confirmed", async () => {
    const { useCases, repository } = setup({ initial: record("CONFIRMED") });

    const result = await useCases.requestManagement(REQUEST);

    expect(result).toEqual({ status: "accepted" });
    expect(repository.deliveryRequests).toEqual([{ purpose: "management", requestedAt: NOW }]);
    expect(repository.current?.managementCredential).toBeNull();
  });

  it("unsubscribes once, clears name, and treats a valid replay as success", async () => {
    const issued = credentialService(NOW).issue({ purpose: "management", subscriberId: "subscriber-1" });
    const confirmedAt = new Date("2026-09-02T00:00:00.000Z");
    const { useCases, repository } = setup({
      initial: record("CONFIRMED", { managementCredential: issued.credential, confirmedAt }),
    });

    expect((await useCases.unsubscribe({ token: issued.token })).status).toBe("unsubscribed");
    expect(repository.current).toMatchObject({
      status: "UNSUBSCRIBED",
      name: null,
      confirmedAt,
      lastUnsubscribedAt: NOW,
    });
    expect((await useCases.unsubscribe({ token: issued.token })).status).toBe("unsubscribed");
    expect(repository.current?.lastUnsubscribedAt).toEqual(NOW);
  });

  it("rejects expired and stale management credentials generically", async () => {
    const expiredAt = new Date(NOW.getTime() - 31 * 60 * 1000);
    const expired = credentialService(expiredAt).issue({ purpose: "management", subscriberId: "subscriber-1" });
    const expiredSetup = setup({
      initial: record("CONFIRMED", { managementCredential: expired.credential }),
    });
    const stale = credentialService(NOW).issue({ purpose: "management", subscriberId: "subscriber-1" });
    const staleSetup = setup({
      initial: record("PENDING", { managementCredential: stale.credential }),
    });

    expect((await expiredSetup.useCases.unsubscribe({ token: expired.token })).status).toBe("invalid-or-expired");
    expect((await staleSetup.useCases.unsubscribe({ token: stale.token })).status).toBe("invalid-or-expired");
  });
});

describe("Newsletter admin queries", () => {
  it("defaults list queries to confirmed and clamps status/search/page", async () => {
    const list = vi.fn().mockResolvedValue({ items: [], total: 0 });
    const { useCases } = setup({ listRepo: { list } });

    await useCases.listSubscribers({ search: " reader ", page: -5, pageSize: 999 });

    expect(list).toHaveBeenCalledWith({ search: "reader", status: "CONFIRMED", page: 1, pageSize: 50 });
  });

  it("returns per-status counts and confirmedAt growth aggregates", async () => {
    const countByStatus = vi.fn().mockResolvedValue({ PENDING: 2, CONFIRMED: 3, UNSUBSCRIBED: 4 });
    const countGrowth = vi.fn().mockResolvedValue({ last7Days: 1, last30Days: 2 });
    const { useCases } = setup({
      listRepo: { list: vi.fn(), countByStatus, countGrowth },
    });

    expect(await useCases.countSubscriberSummary(NOW)).toEqual({
      counts: { PENDING: 2, CONFIRMED: 3, UNSUBSCRIBED: 4 },
      growth: { last7Days: 1, last30Days: 2 },
    });
    expect(countGrowth).toHaveBeenCalledWith({
      since7Days: new Date("2026-08-29T12:00:00.000Z"),
      since30Days: new Date("2026-08-06T12:00:00.000Z"),
      currentConsentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
    });
  });

  it("propagates repository failure so the delivery layer can show a retry state", async () => {
    const { useCases } = setup({
      listRepo: { list: vi.fn().mockRejectedValue(new Error("database unavailable")) },
    });

    await expect(useCases.listSubscribers({})).rejects.toThrow("database unavailable");
  });
});


describe("Newsletter retention application boundary", () => {
  it("returns cleanup counts through the application entry points", async () => {
    const retentionRepo = {
      startHeldRetention: vi.fn(async () => 0),
      purgeExpiredPending: vi.fn(async () => 2),
      clearExpiredCredentials: vi.fn(async () => 3),
    };
    const { useCases } = setup({ retentionRepo });
    await expect(useCases.purgeExpiredPending({ now: NOW, take: 50 })).resolves.toBe(2);
    await expect(useCases.clearExpiredCredentials({ expiredBefore: NOW, take: 50 })).resolves.toBe(3);
    expect(retentionRepo.purgeExpiredPending).toHaveBeenCalledWith({ now: NOW, take: 50 });
    expect(retentionRepo.clearExpiredCredentials).toHaveBeenCalledWith({ expiredBefore: NOW, take: 50 });
  });

  it.each([[true, 1], [false, 0]])("starts held retention only when delivery is ready (%s)", async (ready, calls) => {
    const retentionRepo = { startHeldRetention: vi.fn(async () => 3), purgeExpiredPending: vi.fn(async () => 0), clearExpiredCredentials: vi.fn(async () => 0) };
    const { useCases } = setup({ retentionRepo, deliveryReady: ready });
    await useCases.purgeExpiredPending({ now: NOW, take: 50 });
    expect(retentionRepo.startHeldRetention).toHaveBeenCalledTimes(calls);
  });

  it("propagates retention failures so maintenance can report a failed job", async () => {
    const { useCases } = setup({ retentionRepo: {
      startHeldRetention: async () => 0,
      purgeExpiredPending: async () => { throw new Error("retention unavailable"); },
      clearExpiredCredentials: async () => { throw new Error("retention unavailable"); },
    } });
    await expect(useCases.purgeExpiredPending({ now: NOW, take: 50 })).rejects.toThrow("retention unavailable");
    await expect(useCases.clearExpiredCredentials({ expiredBefore: NOW, take: 50 })).rejects.toThrow("retention unavailable");
  });
});
