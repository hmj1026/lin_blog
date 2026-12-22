/** `SubscriberListRepository` 的 Prisma 唯讀、安全 DTO 實作。 */
import { prisma } from "@/lib/db";
import type { SubscriberListItem, SubscriberListRepository, SubscriberListResult } from "../../application/ports";

/** 後台名單唯一允許離開 infrastructure 邊界的欄位。 */
const subscriberListItemSelect = {
  id: true,
  name: true,
  email: true,
  status: true,
  consentNoticeVersion: true,
  createdAt: true,
  requestedAt: true,
  confirmedAt: true,
  lastUnsubscribedAt: true,
} as const;

export const subscriberListRepositoryPrisma: SubscriberListRepository = {
  async list(params): Promise<SubscriberListResult> {
    // 已知限制（本期刻意不處理）：`contains` + `insensitive` 會編譯為
    // `ILIKE '%q%'`（前置萬用字元），無法使用 `Subscriber` 既有的 btree
    // 索引（email unique、createdAt），因此搜尋走 sequential scan。在本站
    // 預期的訂閱者量級（個人部落格、無匯出/群發功能、pageSize 上限 50、
    // 搜尋字串上限 200）下成本可忽略。當名單成長至數萬筆以上時，升級路徑
    // 為：新增 migration `CREATE EXTENSION IF NOT EXISTS pg_trgm;` 並對
    // `name` / `email` 建立 GIN trigram 索引（`gin_trgm_ops`）。
    const where = {
      status: params.status,
      ...(params.search
        ? {
          OR: [
            { name: { contains: params.search, mode: "insensitive" as const } },
            { email: { contains: params.search, mode: "insensitive" as const } },
          ],
        }
        : {}),
    };

    const skip = (params.page - 1) * params.pageSize;

    const [rows, total] = await Promise.all([
      prisma.subscriber.findMany({
        where,
        select: subscriberListItemSelect,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take: params.pageSize,
      }),
      prisma.subscriber.count({ where }),
    ]);

    const items: SubscriberListItem[] = rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      status: row.status,
      consentNoticeVersion: row.consentNoticeVersion,
      createdAt: row.createdAt,
      requestedAt: row.requestedAt,
      confirmedAt: row.confirmedAt,
      lastUnsubscribedAt: row.lastUnsubscribedAt,
    }));

    return { items, total };
  },

  async countByStatus() {
    const rows = await prisma.subscriber.groupBy({
      by: ["status"],
      _count: { _all: true },
    });
    const counts = { PENDING: 0, CONFIRMED: 0, UNSUBSCRIBED: 0 };
    for (const row of rows) counts[row.status] = row._count._all;
    return counts;
  },

  async countGrowth(params) {
    const [last7Days, last30Days] = await Promise.all([
      prisma.subscriber.count({
        where: {
          status: "CONFIRMED",
          confirmedAt: { gte: params.since7Days },
          consentNoticeVersion: params.currentConsentNoticeVersion,
        },
      }),
      prisma.subscriber.count({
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
