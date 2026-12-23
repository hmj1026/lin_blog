import type { TransactionalEmailMessage } from "./ports";
import type { DeliveryRuntime, DeliveryRunResult, NewsletterDeliveryRepository } from "./delivery-ports";
import { prepareNewsletterDelivery } from "./delivery-preparation";
import { DELIVERY_ATTEMPT_LIMIT, DELIVERY_LEASE_MS, DELIVERY_RUN_BUDGET_MS, DELIVERY_TIMEOUT_MS, deliveryQuotaPeriods } from "../domain/delivery-policy";

/** 唯一持久化寄信執行器；所有 provider 呼叫均在已提交的配額／憑證交易後。 */
export function createNewsletterDispatcher(deps: {
  repo: NewsletterDeliveryRepository; now: () => Date; createId: () => string;
  sleep: (milliseconds: number) => Promise<void>;
  getRuntime: () => Promise<DeliveryRuntime | null>;
  hashPayload: (message: TransactionalEmailMessage) => string;
  /** 記錄寄信元件拋出的例外；不得包含 Email 或信件內容。 */
  warn: (event: string, context: Readonly<Record<string, string>>) => void;
}) {
  return {
    /** 最近執行結果及工作數量，只回傳不含個資的資料。 */
    getStatus: () => deps.repo.getStatus(),

    /** 以全域 lease 協調重疊 Cron；不足一件 timeout 的剩餘預算就停止領取。 */
    async run(): Promise<DeliveryRunResult> {
      const startedAt = deps.now();
      const deadline = new Date(startedAt.getTime() + DELIVERY_RUN_BUDGET_MS);
      const owner = deps.createId();
      const result: DeliveryRunResult = { attempts: 0, accepted: 0, failed: 0, unknown: 0, skipped: 0, blocked: null };
      if (!await deps.repo.acquireWorker({ owner, now: startedAt, leaseUntil: new Date(startedAt.getTime() + DELIVERY_LEASE_MS) })) {
        return { ...result, blocked: "WORKER_BUSY" };
      }
      let errorCode: string | null = null;
      try {
        for (let scanned = 0; scanned < 50 && result.attempts < DELIVERY_ATTEMPT_LIMIT; scanned++) {
          if (deps.now().getTime() - startedAt.getTime() > DELIVERY_RUN_BUDGET_MS - DELIVERY_TIMEOUT_MS) break;
          const runtime = await deps.getRuntime();
          if (!runtime) { result.blocked = "CONFIGURATION_UNAVAILABLE"; break; }
          const now = deps.now();
          if (now.getTime() - startedAt.getTime() > DELIVERY_RUN_BUDGET_MS - DELIVERY_TIMEOUT_MS) break;
          const claimed = await deps.repo.startNext({
            owner, now, clock: deps.now, deadline, fingerprint: runtime.fingerprint,
            prepare: (job, subscription, now) => prepareNewsletterDelivery({ job, subscription, now, runtime, hashPayload: deps.hashPayload }),
          });
          if (claimed.kind === "idle") { result.blocked = claimed.reason; break; }
          if (claimed.kind === "skipped") { result.skipped++; continue; }
          if (claimed.kind === "wait") {
            if (deps.now().getTime() - startedAt.getTime() + claimed.milliseconds > DELIVERY_RUN_BUDGET_MS - DELIVERY_TIMEOUT_MS) break;
            await deps.sleep(claimed.milliseconds);
            continue;
          }
          const sendAt = deps.now();
          if (sendAt.getTime() > deadline.getTime() - DELIVERY_TIMEOUT_MS || sendAt >= claimed.validUntil
            || deliveryQuotaPeriods(sendAt).day !== deliveryQuotaPeriods(claimed.reservedAt).day) {
            await deps.repo.abortUnsent({ now: sendAt, owner, jobId: claimed.jobId, previousJob: claimed.previousJob, previousCredential: claimed.previousCredential });
            result.blocked = "SEND_WINDOW_ENDED";
            break;
          }
          result.attempts++;
          // 此處是唯一 provider 呼叫；DB startNext 已把工作標成 in-flight 並保存預留。
          let sent;
          try { sent = await runtime.sender.send(claimed.message, { idempotencyKey: claimed.idempotencyKey }); }
          catch (error) {
            deps.warn("newsletter.dispatch.send_threw", { jobId: claimed.jobId, error: error instanceof Error ? error.name : "UNKNOWN" });
            sent = { status: "unknown" as const, code: "TRANSPORT_ERROR" as const };
          }
          await deps.repo.finishAttempt({ owner, jobId: claimed.jobId, now: deps.now(), fingerprint: runtime.fingerprint, result: sent });
          if (sent.status === "sent") result.accepted++;
          else if (sent.status === "unknown") result.unknown++;
          else result.failed++;
        }
        return result;
      } catch (error) {
        errorCode = "WORKER_ERROR";
        throw error;
      } finally {
        await deps.repo.releaseWorker({ owner, now: deps.now(), result, errorCode });
      }
    },
  };
}
