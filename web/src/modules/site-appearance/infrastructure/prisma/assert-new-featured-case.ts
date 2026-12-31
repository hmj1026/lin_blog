import type { Prisma } from "@prisma/client";
import { ApiException, FEATURED_CASE_CODE } from "@/lib/errors";
import { isReadablePost } from "@/modules/posts";
import { isEligibleFeaturedCase } from "../../domain/featured-case";

/**
 * 首頁或服務項目頁改選精選案例時，只接受已公開的案例。沿用目前公開的選擇不檢查：
 * 案例之後下架時，頁面其他內容仍可儲存，前台則隱藏整區。
 */
export async function assertNewFeaturedCase(tx: Prisma.TransactionClient, caseId: string, publicCaseId: string) {
  if (!caseId || caseId === publicCaseId) return;
  const found = await tx.post.findFirst({
    where: { id: caseId, deletedAt: null },
    select: { type: true, title: true, status: true, publishedAt: true, deletedAt: true },
  });
  if (!found || !isEligibleFeaturedCase(found, isReadablePost)) {
    throw new ApiException("精選案例須是已公開的案例，請重新選擇", 400, FEATURED_CASE_CODE);
  }
}
