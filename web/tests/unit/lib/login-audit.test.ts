import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_TRACKED_ACCOUNTS, createLoginAudit } from "@/lib/server/login-audit";
import { writeAuditEventSafely } from "@/lib/server/audit-write";

vi.mock("@/lib/server/audit-write", () => ({ writeAuditEventSafely: vi.fn().mockResolvedValue(true) }));

const MINUTE = 60_000;

describe("登入紀錄", () => {
  let now = 0;
  let store: Map<string, { failures: number[]; reportedAt?: number }>;
  let audit: ReturnType<typeof createLoginAudit>;
  const fail = async (times: number, account: string | null = "u1") => {
    for (let index = 0; index < times; index += 1) await audit.failed(account);
  };
  const recorded = () => vi.mocked(writeAuditEventSafely).mock.calls.map(([event]) => event);

  beforeEach(() => {
    vi.clearAllMocks();
    now = 1_000_000;
    store = new Map();
    audit = createLoginAudit({ now: () => now, store });
  });

  it("登入成功記下帳號識別碼", async () => {
    await audit.succeeded("u1");
    expect(recorded()).toEqual([{ actorId: "u1", action: "auth.login_succeeded", resourceType: "user", resourceId: "u1" }]);
  });

  it("連續失敗第 5 次記一筆，操作者為系統", async () => {
    await fail(4);
    expect(recorded()).toEqual([]);
    await fail(1);
    expect(recorded()).toEqual([{
      actorId: "system", action: "auth.login_failed_repeatedly", resourceType: "user", resourceId: "u1", summary: { affectedCount: 5 },
    }]);
  });

  it("記錄後 15 分鐘內不重複，之後重新計數", async () => {
    await fail(5);
    now += 14 * MINUTE;
    await fail(10);
    expect(recorded()).toHaveLength(1);
    now += 2 * MINUTE;
    await fail(4);
    expect(recorded()).toHaveLength(1);
    await fail(1);
    expect(recorded()).toHaveLength(2);
  });

  it("登入成功後重新計數，但不解除 15 分鐘內不重複的限制", async () => {
    await fail(4);
    await audit.succeeded("u1");
    vi.mocked(writeAuditEventSafely).mockClear();
    await fail(4);
    expect(recorded()).toEqual([]);
    await fail(1);
    expect(recorded()).toHaveLength(1);
    await audit.succeeded("u1");
    vi.mocked(writeAuditEventSafely).mockClear();
    await fail(5);
    expect(recorded()).toEqual([]);
  });

  it("超過 15 分鐘的失敗不計入", async () => {
    await fail(4);
    now += 16 * MINUTE;
    await fail(1);
    expect(recorded()).toEqual([]);
  });

  it("不同帳號分開計數，不明帳號共用一個", async () => {
    await fail(4, "u1");
    await fail(4, "u2");
    await fail(5, null);
    expect(recorded().map(({ resourceId }) => resourceId)).toEqual(["unknown-account"]);
  });

  it("過期項目會清除，總數不超過上限", async () => {
    for (let index = 0; index < MAX_TRACKED_ACCOUNTS + 5; index += 1) await audit.failed(`u${index}`);
    expect(store.size).toBe(MAX_TRACKED_ACCOUNTS);
    now += 16 * MINUTE;
    await audit.failed("later");
    expect([...store.keys()]).toEqual(["later"]);
  });
});
