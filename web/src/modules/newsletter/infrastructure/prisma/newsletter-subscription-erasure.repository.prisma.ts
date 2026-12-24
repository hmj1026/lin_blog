import { prisma } from "@/lib/db";
import { NewsletterDeliveryBusy } from "../../application/delivery-coordination";
import type { NewsletterSubscriptionErasureRepository } from "../../application/subscription-erasure";
import { assertNoActiveDelivery, lockState, lockSubscription } from "./delivery-locks";

export const newsletterSubscriptionErasureRepositoryPrisma: NewsletterSubscriptionErasureRepository = {
  async erase({ id, refuse }) {
    try {
      return await prisma.$transaction(async (tx) => {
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
        return "erased" as const;
      });
    } catch (error) {
      // 不在交易外等待寄送結束：結果可能不明，請管理者稍後再試
      if (error instanceof NewsletterDeliveryBusy) return "sending";
      throw error;
    }
  },
};
