import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordAuditEventInTransaction } from "@/modules/audit/record";
import { NewsletterDeliveryBusy } from "../../application/delivery-coordination";
import type { NewsletterSubscriptionErasureRepository } from "../../application/subscription-erasure";
import { assertNoActiveDelivery, lockState, lockSubscription } from "./delivery-locks";

const TRANSACTION_TIMEOUT_MS = 20_000;
/** 單次鎖等待上限，短於交易逾時，讓逾時能以固定結果回報。 */
const LOCK_TIMEOUT_MS = 15_000;

/** 鎖等待逾時（55P03）、交易逾時或死結：沒有任何寫入提交，可以重試。 */
function isLockWaitFailure(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2028", "P2034"].includes(error.code)) return true;
  // 原生查詢與一般查詢回報 PostgreSQL 代碼的位置不同，訊息內都有
  return error instanceof Error && error.message.includes("55P03");
}

export function createSubscriptionErasureRepository(
  { lockTimeoutMs = LOCK_TIMEOUT_MS }: { lockTimeoutMs?: number } = {}
): NewsletterSubscriptionErasureRepository {
  return {
    async erase({ id, actorId, refuse }) {
      try {
        return await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('lock_timeout', ${String(lockTimeoutMs)}, true)`;
          // 與寄送工作相同的鎖順序（state → subscription → job）：工作轉為寄送中與刪除只會一先一後
          await lockState(tx);
          await lockSubscription(tx, id);
          const current = await tx.newsletterSubscription.findUnique({ where: { id }, select: { email: true, status: true } });
          if (!current) return "not-found" as const;
          const refusal = refuse(current);
          if (refusal) return refusal;
          await assertNoActiveDelivery(tx, id);
          // 寄送工作與補寄名單由外鍵一併刪除；批次進度由資料庫觸發器併入彙總
          await tx.newsletterSubscription.delete({ where: { id }, select: { id: true } });
          // 無法復原的操作一定要留下紀錄；只記操作者、識別碼與結果
          await recordAuditEventInTransaction(tx, {
            actorId, action: "newsletter.subscription_erased", resourceType: "newsletter-subscription", resourceId: id,
            summary: { affectedCount: 1 },
          });
          return "erased" as const;
        }, { timeout: TRANSACTION_TIMEOUT_MS });
      } catch (error) {
        // 不在交易外等待寄送結束：結果可能不明，請管理者稍後再試
        if (error instanceof NewsletterDeliveryBusy) return "sending";
        if (isLockWaitFailure(error)) return "busy";
        throw error;
      }
    },
  };
}

export const newsletterSubscriptionErasureRepositoryPrisma = createSubscriptionErasureRepository();
