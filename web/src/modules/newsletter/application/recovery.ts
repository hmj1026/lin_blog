import type { DeliveryJobRecord, DeliveryRuntime, DispatchPreparation } from "./delivery-ports";
import type { NewsletterSubscriptionRecord, TransactionalEmailMessage } from "./ports";
import { prepareNewsletterDelivery } from "./delivery-preparation";

/** 核對只處理工作狀態，不提供換 key 或設定訂閱已確認的能力。 */
export type NewsletterRecoveryAction = "retry" | "close";

/** Application 不接受 provider 原始 payload 或人工輸入的 PII。 */
export interface NewsletterRecoveryRepository {
  purgeDeliveryMetadata(input: { now: Date; take: number }): Promise<number>;
  listRecoveryCandidates(take: number): Promise<Array<{ job: DeliveryJobRecord; subscription: NewsletterSubscriptionRecord | null }>>;
  operateDelivery(input: { id: string; now: Date; action: NewsletterRecoveryAction;
    prepare: (job: DeliveryJobRecord, subscription: NewsletterSubscriptionRecord | null) => DispatchPreparation;
  }): Promise<{ id: string; status: string }>;
}

/** 狀態或安全重試條件已改變；呼叫端應重新讀取。 */
export class NewsletterRecoveryConflict extends Error {
  constructor() { super("Newsletter delivery cannot be changed in its current state"); }
}

/** 重試與核對的 application 邊界；傳輸仍只由 dispatcher 執行。 */
export function createNewsletterRecovery(deps: {
  repo: NewsletterRecoveryRepository; now: () => Date; getRuntime: () => Promise<DeliveryRuntime | null>;
  hashPayload: (message: TransactionalEmailMessage) => string;
}) {
  /** 所有入口共用原訊息資格檢查，永久拒絕不能藉人工操作重試。 */
  function prepare(job: DeliveryJobRecord, subscription: NewsletterSubscriptionRecord | null, runtime: DeliveryRuntime | null): DispatchPreparation {
    if (!runtime || !["UNKNOWN", "RETRYABLE"].includes(job.status) || ["INVALID_REQUEST", "AUTHENTICATION"].includes(job.errorCode ?? "")) return { kind: "cancel", code: "INELIGIBLE" };
    return prepareNewsletterDelivery({ job, subscription, runtime, now: deps.now(), hashPayload: deps.hashPayload });
  }
  return {
    /** 不依賴寄信 runtime，完成工作最多保留 30 天最小中繼資料。 */
    purgeCompleted: (take: number) => deps.repo.purgeDeliveryMetadata({ now: deps.now(), take }),

    /** 最多顯示 50 筆待處理工作；只回傳用途、時間、狀態和操作資格。 */
    async list() {
      const [candidates, runtime] = await Promise.all([deps.repo.listRecoveryCandidates(50), deps.getRuntime()]);
      return candidates.map(({ job, subscription }) => ({ id: job.id, purpose: job.purpose, status: job.status, attempts: job.attempts,
        firstAttemptAt: job.firstAttemptAt, nextAttemptAt: job.nextAttemptAt, errorCode: job.errorCode,
        canRetry: prepare(job, subscription, runtime).kind === "ready",
      }));
    },
    /** 交易內再驗證；close 保留未知預算，不聲稱 provider 接受。 */
    async operate(input: { id: string; action: NewsletterRecoveryAction }) {
      const runtime = input.action === "retry" ? await deps.getRuntime() : null;
      return deps.repo.operateDelivery({ ...input, now: deps.now(), prepare: (job, subscription) => prepare(job, subscription, runtime) });
    },
  };
}
