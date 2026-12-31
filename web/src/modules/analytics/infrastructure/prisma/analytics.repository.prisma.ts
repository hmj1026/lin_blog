import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { AnalyticsRepository, ListPostViewEventsFilter, PostViewEventRecord } from "../../application/ports";
import { mapDeviceTypeFromPrisma, mapDeviceTypeToPrisma } from "./mappers";

export const analyticsRepositoryPrisma: AnalyticsRepository = {
  async getPostSummary(postId) {
    const post = await prisma.post.findUnique({ where: { id: postId }, select: { id: true, slug: true, title: true, deletedAt: true } });
    return post ?? null;
  },

  async listPostAnalyticsSummaries(params) {
    const hasPostFilters = Boolean(params.categoryId || params.tagId || params.publishedFrom || params.publishedTo);
    let postFilter = Prisma.empty;
    if (hasPostFilters) {
      const posts = await prisma.post.findMany({
        where: {
          deletedAt: null,
          categories: params.categoryId ? { some: { id: params.categoryId } } : undefined,
          tags: params.tagId ? { some: { id: params.tagId } } : undefined,
          publishedAt: params.publishedFrom || params.publishedTo ? { gte: params.publishedFrom, lte: params.publishedTo } : undefined,
        },
        select: { id: true },
      });
      if (posts.length === 0) return [];
      postFilter = Prisma.sql`AND p."id" IN (${Prisma.join(posts.map((post) => post.id))})`;
    }
    const rows = await prisma.$queryRaw<Array<{
      postId: string;
      slug: string;
      title: string;
      views: bigint;
      uniqueCount: bigint;
      previousViews: bigint;
      previousUniqueCount: bigint;
      lastViewedAt: Date | null;
    }>>`
      SELECT
        p."id" AS "postId",
        p."slug" AS "slug",
        p."title" AS "title",
        COUNT(*) FILTER (
          WHERE e."viewedAt" >= ${params.since} AND e."viewedAt" < ${params.until}
        ) AS "views",
        COUNT(DISTINCT e."fingerprint") FILTER (
          WHERE e."viewedAt" >= ${params.since} AND e."viewedAt" < ${params.until}
        ) AS "uniqueCount",
        COUNT(*) FILTER (
          WHERE e."viewedAt" >= ${params.previousSince} AND e."viewedAt" < ${params.previousUntil}
        ) AS "previousViews",
        COUNT(DISTINCT e."fingerprint") FILTER (
          WHERE e."viewedAt" >= ${params.previousSince} AND e."viewedAt" < ${params.previousUntil}
        ) AS "previousUniqueCount",
        MAX(e."viewedAt") FILTER (
          WHERE e."viewedAt" >= ${params.since} AND e."viewedAt" < ${params.until}
        ) AS "lastViewedAt"
      FROM "PostViewEvent" e
      INNER JOIN "Post" p ON p."id" = e."postId"
      WHERE e."deletedAt" IS NULL
        AND p."deletedAt" IS NULL
        AND e."viewedAt" >= ${params.previousSince}
        AND e."viewedAt" < ${params.until}
        ${postFilter}
      GROUP BY p."id", p."slug", p."title"
      -- 不以「本期 count > 0」過濾：前期有流量、本期降為零的文章仍須納入衰退／比較報表。
      -- WHERE 已限定事件落在 [previousSince, until)，每個分組必有前期或本期事件，無需額外 HAVING。
      ORDER BY "views" DESC, "uniqueCount" DESC, p."id" ASC
    `;

    return rows.map((row) => ({
      ...row,
      views: Number(row.views),
      uniqueCount: Number(row.uniqueCount),
      previousViews: Number(row.previousViews),
      previousUniqueCount: Number(row.previousUniqueCount),
    }));
  },

  async listSourceCounts(params) {
    const rows = await prisma.postViewEvent.groupBy({
      by: ["postId", "source"],
      where: { deletedAt: null, viewedAt: { gte: params.since, lt: params.until }, postId: { in: params.postIds } },
      _count: { id: true },
    });
    return rows.map(({ postId, source, _count }) => ({ postId, source, count: _count.id }));
  },

  async findRecentViewEvent(params) {
    const recent = await prisma.postViewEvent.findFirst({
      where: { postId: params.postId, fingerprint: params.fingerprint, viewedAt: { gte: params.since }, deletedAt: null },
      select: { id: true },
      orderBy: { viewedAt: "desc" },
    });
    return recent ?? null;
  },

  async createViewEvent(data) {
    return prisma.postViewEvent.create({
      data: {
        postId: data.postId,
        slug: data.slug,
        ip: data.ip,
        userAgent: data.userAgent,
        referer: data.referer ?? null,
        source: data.source ?? null,
        acceptLanguage: data.acceptLanguage ?? null,
        deviceType: mapDeviceTypeToPrisma(data.deviceType),
        fingerprint: data.fingerprint,
      },
      select: { id: true },
    });
  },

  async listPostViewEvents(params) {
    const [[{ total }], events] = await Promise.all([
      prisma.$queryRaw<Array<{ total: number }>>`SELECT COUNT(*)::int AS "total" FROM "PostViewEvent" e WHERE ${viewEventsWhere(params.filter)}`,
      prisma.$queryRaw<Array<Omit<PostViewEventRecord, "deviceType"> & { deviceType: string }>>(viewEventsPageQuery(params)),
    ]);
    return { total, events: events.map((event) => ({ ...event, deviceType: mapDeviceTypeFromPrisma(event.deviceType) })) };
  },

  async summarizePostViewEvents(filter) {
    const rows = await prisma.$queryRaw<SummaryRow[]>(viewEventsSummaryQuery(filter));
    const of = (dimension: SummaryRow["dimension"]) => rows.filter((row) => row.dimension === dimension);
    const [total] = of("total");
    return {
      views: total.views,
      visitors: total.visitors,
      sources: of("source").map(({ source, views }) => ({ source, count: views })),
      devices: of("device").map(({ deviceType, views }) => ({ deviceType: mapDeviceTypeFromPrisma(deviceType!), count: views })),
      days: of("day").map(({ day, views }) => ({ date: day!, count: views })),
    };
  },
};

type SummaryRow = {
  dimension: "total" | "source" | "device" | "day";
  source: string | null;
  deviceType: string | null;
  day: string | null;
  views: number;
  visitors: number;
};

/** 瀏覽明細的唯一條件來源；筆數、逐筆與摘要都用這一份，事件資料表的別名須為 e。 */
function viewEventsWhere(filter: ListPostViewEventsFilter): Prisma.Sql {
  const contains = (value: string) => `%${value}%`;
  const conditions = [Prisma.sql`e."deletedAt" IS NULL`, Prisma.sql`e."postId" = ${filter.postId}`];
  if (filter.since) conditions.push(Prisma.sql`e."viewedAt" >= ${filter.since}::timestamp`);
  if (filter.until) conditions.push(Prisma.sql`e."viewedAt" <= ${filter.until}::timestamp`);
  if (filter.deviceType) conditions.push(Prisma.sql`e."deviceType" = ${mapDeviceTypeToPrisma(filter.deviceType)}::"DeviceType"`);
  if (filter.source === null) conditions.push(Prisma.sql`e."source" IS NULL`);
  else if (filter.source !== undefined) conditions.push(Prisma.sql`e."source" = ${filter.source}`);
  if (filter.ip) {
    conditions.push(filter.ip.mode === "equals" ? Prisma.sql`e."ip" = ${filter.ip.value}` : Prisma.sql`e."ip" LIKE ${contains(filter.ip.value)}`);
  }
  if (filter.userAgentContains) conditions.push(Prisma.sql`e."userAgent" LIKE ${contains(filter.userAgentContains)}`);
  if (filter.refererContains) conditions.push(Prisma.sql`e."referer" LIKE ${contains(filter.refererContains)}`);
  return Prisma.join(conditions, " AND ");
}

/** 逐筆資料的一頁；匯出供整合測試檢查查詢計畫。 */
export function viewEventsPageQuery({ filter, page, pageSize }: { filter: ListPostViewEventsFilter; page: number; pageSize: number }): Prisma.Sql {
  return Prisma.sql`
    SELECT e."id", e."postId", e."viewedAt", e."ip", e."userAgent", e."referer", e."source", e."acceptLanguage",
      e."deviceType"::text AS "deviceType", e."fingerprint"
    FROM "PostViewEvent" e
    WHERE ${viewEventsWhere(filter)}
    ORDER BY e."viewedAt" DESC
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
}

/**
 * 一次查詢算出總數與各組小計，數字取自同一時點，各組加總必等於總數；匯出供整合測試檢查查詢計畫。
 * viewedAt 是不含時區的 UTC 時間，明確換算成台北日期，不受連線的 TimeZone 影響。
 */
export function viewEventsSummaryQuery(filter: ListPostViewEventsFilter): Prisma.Sql {
  return Prisma.sql`
    SELECT
      CASE
        WHEN GROUPING(v."source") = 0 THEN 'source'
        WHEN GROUPING(v."deviceType") = 0 THEN 'device'
        WHEN GROUPING(v."day") = 0 THEN 'day'
        ELSE 'total'
      END AS "dimension",
      v."source", v."deviceType", v."day",
      COUNT(*)::int AS "views",
      COUNT(DISTINCT v."fingerprint")::int AS "visitors"
    FROM (
      SELECT e."source", e."deviceType"::text AS "deviceType", e."fingerprint",
        to_char(e."viewedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Taipei', 'YYYY-MM-DD') AS "day"
      FROM "PostViewEvent" e
      WHERE ${viewEventsWhere(filter)}
    ) v
    GROUP BY GROUPING SETS ((), (v."source"), (v."deviceType"), (v."day"))`;
}
