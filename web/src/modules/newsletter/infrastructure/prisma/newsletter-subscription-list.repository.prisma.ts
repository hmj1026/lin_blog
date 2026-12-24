/** `NewsletterSubscriptionListRepository` 的 Prisma 唯讀、安全 DTO 實作。 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { isNewsletterPlacement } from "../../domain/placement";
import type { NewsletterSubscriptionExportRepository, NewsletterSubscriptionFilter } from "../../application/subscription-export";
import type { NewsletterSubscriptionListItem, NewsletterSubscriptionListRepository, NewsletterSubscriptionListResult } from "../../application/ports";

/** 後台名單唯一允許離開 infrastructure 邊界的欄位。 */
const newsletterSubscriptionListItemSelect = {
  id: true,
  name: true,
  email: true,
  status: true,
  consentNoticeVersion: true,
  createdAt: true,
  requestedAt: true,
  confirmedAt: true,
  lastUnsubscribedAt: true,
  subscribePlacement: true,
} as const;

type ListRow = Omit<NewsletterSubscriptionListItem, "placement"> & { subscribePlacement: string | null };

/** 逐欄映射，不讓白名單以外的欄位隨 row 流出。 */
function toListItem(row: ListRow): NewsletterSubscriptionListItem {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    status: row.status,
    consentNoticeVersion: row.consentNoticeVersion,
    placement: isNewsletterPlacement(row.subscribePlacement) ? row.subscribePlacement : null,
    createdAt: row.createdAt,
    requestedAt: row.requestedAt,
    confirmedAt: row.confirmedAt,
    lastUnsubscribedAt: row.lastUnsubscribedAt,
  };
}

/** 名單與匯出共用的篩選條件。 */
function toWhere({ status, search }: NewsletterSubscriptionFilter): Prisma.NewsletterSubscriptionWhereInput {
  return {
    status,
    ...(search
      ? {
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
        ],
      }
      : {}),
  };
}

const newestFirst: Prisma.NewsletterSubscriptionOrderByWithRelationInput[] = [{ createdAt: "desc" }, { id: "desc" }];

export const newsletterSubscriptionExportRepositoryPrisma: NewsletterSubscriptionExportRepository = {
  count(filter) {
    return prisma.newsletterSubscription.count({ where: toWhere(filter) });
  },

  async listBatch(filter, after, take) {
    // 單靠 OR 無法當索引條件；外層的 createdAt 上界讓查詢直接定位到游標位置
    const cursor: Prisma.NewsletterSubscriptionWhereInput[] = after
      ? [
        { createdAt: { lte: after.createdAt } },
        { OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] },
      ]
      : [];
    const rows = await prisma.newsletterSubscription.findMany({
      where: { AND: [toWhere(filter), ...cursor] },
      select: newsletterSubscriptionListItemSelect,
      orderBy: newestFirst,
      take,
    });
    return rows.map(toListItem);
  },
};

export const newsletterSubscriptionListRepositoryPrisma: NewsletterSubscriptionListRepository = {
  async list(params): Promise<NewsletterSubscriptionListResult> {
    // 已知限制（本期刻意不處理）：`contains` + `insensitive` 會編譯為
    // `ILIKE '%q%'`（前置萬用字元），無法使用 `NewsletterSubscription` 既有的 btree
    // 索引（email unique、createdAt），因此搜尋走 sequential scan。在本站
    // 預期的訂閱關係筆數（個人部落格、無群發功能、pageSize 上限 50、
    // 搜尋字串上限 200）下成本可忽略。當名單成長至數萬筆以上時，升級路徑
    // 為：新增 migration `CREATE EXTENSION IF NOT EXISTS pg_trgm;` 並對
    // `name` / `email` 建立 GIN trigram 索引（`gin_trgm_ops`）。
    const where = toWhere(params);

    const skip = (params.page - 1) * params.pageSize;

    const [rows, total] = await Promise.all([
      prisma.newsletterSubscription.findMany({
        where,
        select: newsletterSubscriptionListItemSelect,
        orderBy: newestFirst,
        skip,
        take: params.pageSize,
      }),
      prisma.newsletterSubscription.count({ where }),
    ]);

    return { items: rows.map(toListItem), total };
  },

  async countByStatus() {
    const rows = await prisma.newsletterSubscription.groupBy({
      by: ["status"],
      _count: { _all: true },
    });
    const counts = { PENDING: 0, CONFIRMED: 0, UNSUBSCRIBED: 0 };
    for (const row of rows) counts[row.status] = row._count._all;
    return counts;
  },

  async countGrowth(params) {
    const [last7Days, last30Days] = await Promise.all([
      prisma.newsletterSubscription.count({
        where: {
          status: "CONFIRMED",
          confirmedAt: { gte: params.since7Days },
          consentNoticeVersion: params.currentConsentNoticeVersion,
        },
      }),
      prisma.newsletterSubscription.count({
        where: {
          status: "CONFIRMED",
          confirmedAt: { gte: params.since30Days },
          consentNoticeVersion: params.currentConsentNoticeVersion,
        },
      }),
    ]);
    return { last7Days, last30Days };
  },
};
