import type { TransactionalEmailMessage } from "./ports";
import type { DeliveryRuntime, DeliveryRunResult, DispatchPreparation, NewsletterDeliveryRepository } from "./delivery-ports";
import { getPendingRequestDeadline } from "../domain/request-policy";
import { DELIVERY_ATTEMPT_LIMIT, DELIVERY_COOLDOWN_MS, DELIVERY_LEASE_MS, DELIVERY_RUN_BUDGET_MS, DELIVERY_TIMEOUT_MS, deliveryQuotaPeriods } from "../domain/delivery-policy";
import { buildNewsletterActionUrl, renderNewsletterTransactionalEmail, renderNewsletterTestEmail } from "./email-templates";

/** 唯一持久化寄信執行器；所有 provider 呼叫均在已提交的配額／憑證交易後。 */
export function createNewsletterDispatcher(deps: {
  repo: NewsletterDeliveryRepository; now: () => Date; createId: () => string;
  sleep: (milliseconds: number) => Promise<void>;
  getRuntime: () => Promise<DeliveryRuntime | null>;
  hashPayload: (message: TransactionalEmailMessage) => string;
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
            prepare(job, subscriber, now): DispatchPreparation {
              const purpose = job.purpose;
              if (purpose === "test") {
                if (!runtime.testRecipient || job.configurationFingerprint !== runtime.fingerprint) return { kind: "cancel", code: "INELIGIBLE" };
                const message = renderNewsletterTestEmail(runtime.testRecipient);
                return { kind: "ready", message, credential: null, payloadFingerprint: deps.hashPayload(message) };
              }
              if (!subscriber) return { kind: "cancel", code: "INELIGIBLE" };
              if (purpose !== "confirmation" && purpose !== "management") return { kind: "cancel", code: "INELIGIBLE" };
              if (job.requestId !== (subscriber.request?.id ?? null)
                || (purpose === "confirmation" ? subscriber.status !== "PENDING" : subscriber.status !== "CONFIRMED" || subscriber.confirmedAt?.getTime() !== job.confirmedAt?.getTime())) {
                return { kind: "cancel", code: "INELIGIBLE" };
              }
              if (purpose === "confirmation" && getPendingRequestDeadline(subscriber).getTime() <= now.getTime()) return { kind: "cancel", code: "REQUEST_EXPIRED" };
              // #61 不自動重試已開始過的工作；中斷會保留 UNKNOWN 供後續安全核對。
              if (job.attempts !== 0) return { kind: "cancel", code: "PAYLOAD_CHANGED" };
              const existing = purpose === "confirmation" ? subscriber.confirmationCredential : subscriber.managementCredential;
              const prepared = runtime.credentialService.prepareDelivery({ purpose, subscriberId: subscriber.id, existing });
              if (prepared.action === "suppressed") return { kind: "defer", until: new Date(existing!.deliveryRequestedAt.getTime() + DELIVERY_COOLDOWN_MS) };
              const message = renderNewsletterTransactionalEmail({ purpose, to: subscriber.email,
                actionUrl: buildNewsletterActionUrl({ siteUrl: runtime.context.siteUrl, purpose, token: prepared.token }),
                privacyEmail: runtime.context.privacyEmail,
              });
              return { kind: "ready", message, credential: prepared.credential, payloadFingerprint: deps.hashPayload(message) };
            },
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
            await deps.repo.abortUnsent({ now: sendAt, owner, jobId: claimed.jobId, previousCredential: claimed.previousCredential });
            result.blocked = "SEND_WINDOW_ENDED";
            break;
          }
          result.attempts++;
          // 此處是唯一 provider 呼叫；DB startNext 已把工作標成 in-flight 並保存預留。
          let sent;
          try { sent = await runtime.sender.send(claimed.message, { idempotencyKey: claimed.idempotencyKey }); }
          catch { sent = { status: "unknown" as const, code: "TRANSPORT_ERROR" as const }; }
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
