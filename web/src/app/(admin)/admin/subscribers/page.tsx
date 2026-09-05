import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { sessionHasPermission } from "@/lib/rbac";
import { SubscriberListClient } from "@/components/admin/subscriber-list-client";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { newsletterQueries } from "@/lib/server-queries";
import { logger } from "@/lib/logger";
import { normalizeSubscriberStatus } from "@/modules/newsletter/client";

type Props = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function positiveInteger(value: string | undefined, fallback: number) {
  return value && /^\d+$/.test(value) && Number(value) > 0 ? Number(value) : fallback;
}

/**
 * 後台訂閱者名單頁（唯讀）。
 *
 * 受 `subscribers:view` 權限保護（預設僅 ADMIN）；缺少權限時顯示拒絕狀態，
 * 且不得渲染任何訂閱者資料。
 */
export default async function AdminSubscribersPage({ searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return <AdminAccessDenied />;
  if (!sessionHasPermission(session, "subscribers:view")) return <AdminAccessDenied />;

  const query = (await searchParams) ?? {};
  const search = first(query.q)?.trim().slice(0, 200) || undefined;
  const status = normalizeSubscriberStatus(first(query.status));
  const page = positiveInteger(first(query.page), 1);
  const pageSize = positiveInteger(first(query.pageSize), 20);

  let data:
    | {
        result: Awaited<ReturnType<typeof newsletterQueries.listSubscribers>>;
        summary: Awaited<ReturnType<typeof newsletterQueries.countSubscriberSummary>>;
      }
    | null = null;
  try {
    const [result, summary] = await Promise.all([
      newsletterQueries.listSubscribers({ search, status, page, pageSize }),
      newsletterQueries.countSubscriberSummary(),
    ]);
    data = { result, summary };
  } catch {
    logger.error("admin.subscribers.page_load_failed", { code: "QUERY_FAILED" });
    data = null;
  }

  if (!data) {
    return <SubscriberListClient
      items={[]}
      filters={{ search: search ?? "", status: "CONFIRMED" }}
      pagination={{ page: 1, pageSize: 20, total: 0, totalPages: 1 }}
      counts={{ PENDING: 0, CONFIRMED: 0, UNSUBSCRIBED: 0 }}
      growth={{ last7Days: 0, last30Days: 0 }}
      loadError
    />;
  }
  return <SubscriberListClient
    items={data.result.items.map((item) => ({
      ...item,
      createdAt: item.createdAt.toISOString(),
      requestedAt: item.requestedAt.toISOString(),
      confirmedAt: item.confirmedAt?.toISOString() ?? null,
      lastUnsubscribedAt: item.lastUnsubscribedAt?.toISOString() ?? null,
    }))}
    filters={{ search: search ?? "", status: data.result.status }}
    pagination={{ page: data.result.page, pageSize: data.result.pageSize, total: data.result.total, totalPages: Math.max(1, Math.ceil(data.result.total / data.result.pageSize)) }}
    counts={data.summary.counts}
    growth={data.summary.growth}
  />;
}
