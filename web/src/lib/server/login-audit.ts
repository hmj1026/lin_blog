import "server-only";

import { writeAuditEventSafely } from "@/lib/server/audit-write";
import { SYSTEM_ACTOR_ID, UNKNOWN_ACCOUNT_ID } from "@/modules/audit";

const WINDOW_MS = 15 * 60_000;
const FAILURE_THRESHOLD = 5;
/** 追蹤帳號數的硬上限；超過時淘汰最早加入的帳號。 */
export const MAX_TRACKED_ACCOUNTS = 1000;

type Tracked = { failures: number[]; reportedAt?: number };

/**
 * 登入成功與連續失敗的紀錄。失敗次數只存在本程序的記憶體，符合目前單一執行個體；
 * 只使用帳號識別碼，不接收 Email、密碼與 IP。
 */
export function createLoginAudit({ now = Date.now, store = new Map<string, Tracked>() }: { now?: () => number; store?: Map<string, Tracked> } = {}) {
  /** 移除過期的失敗與項目，並回傳仍有效的狀態。 */
  function currentState(accountId: string): Tracked {
    const since = now() - WINDOW_MS;
    for (const [id, tracked] of store) {
      const failures = tracked.failures.filter((time) => time > since);
      const reportedAt = tracked.reportedAt !== undefined && tracked.reportedAt > since ? tracked.reportedAt : undefined;
      if (failures.length === 0 && reportedAt === undefined) store.delete(id);
      else store.set(id, { failures, reportedAt });
    }
    return store.get(accountId) ?? { failures: [] };
  }

  function save(accountId: string, tracked: Tracked) {
    const oldest = store.keys().next().value;
    if (!store.has(accountId) && store.size >= MAX_TRACKED_ACCOUNTS && oldest !== undefined) store.delete(oldest);
    store.set(accountId, tracked);
  }

  return {
    /** 登入成功：重新計算連續失敗，但保留「這段時間已記錄過」。 */
    async succeeded(accountId: string): Promise<void> {
      const { reportedAt } = currentState(accountId);
      if (reportedAt === undefined) store.delete(accountId);
      else save(accountId, { failures: [], reportedAt });
      await writeAuditEventSafely({ actorId: accountId, action: "auth.login_succeeded", resourceType: "user", resourceId: accountId });
    },

    /** 登入失敗；帳號不存在時傳入 `null`，全部共用一個計數。 */
    async failed(accountId: string | null): Promise<void> {
      const id = accountId ?? UNKNOWN_ACCOUNT_ID;
      const { failures, reportedAt } = currentState(id);
      if (reportedAt !== undefined) return;
      const next = [...failures, now()];
      if (next.length < FAILURE_THRESHOLD) return save(id, { failures: next });
      save(id, { failures: [], reportedAt: now() });
      // 不能證明是帳號本人操作，操作者記為系統
      await writeAuditEventSafely({
        actorId: SYSTEM_ACTOR_ID, action: "auth.login_failed_repeatedly", resourceType: "user", resourceId: id,
        summary: { affectedCount: next.length },
      });
    },
  };
}

export const loginAudit = createLoginAudit();
