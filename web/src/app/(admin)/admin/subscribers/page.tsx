import { NewsletterBackfillPreviewClient } from "@/components/admin/newsletter-backfill-preview-client";
import { NewsletterRecoveryClient } from "@/components/admin/newsletter-recovery-client";
import { NewsletterTestClient } from "@/components/admin/newsletter-test-client";
import { NewsletterSettingsClient } from "@/components/admin/newsletter-settings-client";
import { NewsletterWorkStatus } from "@/components/admin/newsletter-work-status";
import { newsletterDeliveryUseCases, newsletterAdministration, newsletterRecovery } from "@/modules/newsletter";
import { siteSettingsUseCases } from "@/modules/site-settings";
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
 * 後台訂閱管理頁（名單唯讀、設定依權限修改）。
 *
 * 受 `subscribers:view` 權限保護（預設僅 ADMIN）；缺少權限時顯示拒絕狀態，
 * 且不得渲染任何訂閱者資料。
 */
export default async function AdminSubscribersPage({ searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return <AdminAccessDenied />;
  if (!sessionHasPermission(session, "subscribers:view")) return <AdminAccessDenied />;

  const settingsPromise = siteSettingsUseCases.getNewsletterSettings().catch(() => {
    logger.error("admin.subscribers.settings_load_failed", { code: "QUERY_FAILED" });
    return null;
  });
  const workStatusPromise = newsletterDeliveryUseCases.getStatus().catch(() => {
    logger.error("admin.subscribers.delivery_status_failed", { code: "QUERY_FAILED" });
    return null;
  });
  const testStatusPromise = newsletterAdministration.getStatus().catch(() => {
    logger.error("admin.subscribers.test_status_failed", { code: "QUERY_FAILED" });
    return null;
  });
  const recoveryPromise = newsletterRecovery.list().catch(() => {
    logger.error("admin.subscribers.recovery_failed", { code: "QUERY_FAILED" });
    return null;
  });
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

  const settings = await settingsPromise;
  const workStatusPanel = <NewsletterWorkStatus status={await workStatusPromise} />;
  const testPanel = <NewsletterTestClient initialStatus={await testStatusPromise} canSend={sessionHasPermission(session, "subscribers:send")} />;
  const recoveryPanel = <NewsletterRecoveryClient initialItems={await recoveryPromise} canSend={sessionHasPermission(session, "subscribers:send")} />;
  const previewPanel = <NewsletterBackfillPreviewClient canSend={sessionHasPermission(session, "subscribers:send")} />;
  const settingsPanel = settings
    ? <NewsletterSettingsClient initialSettings={settings} canConfigure={sessionHasPermission(session, "subscribers:configure")} />
    : <p role="alert">設定暫時無法讀取。<a href="/admin/subscribers" className="underline">重新載入</a></p>;

  if (!data) {
    return <div className="space-y-6">{settingsPanel}{testPanel}{workStatusPanel}{recoveryPanel}{previewPanel}<SubscriberListClient
      items={[]}
      filters={{ search: search ?? "", status: "CONFIRMED" }}
      pagination={{ page: 1, pageSize: 20, total: 0, totalPages: 1 }}
      counts={{ PENDING: 0, CONFIRMED: 0, UNSUBSCRIBED: 0 }}
      growth={{ last7Days: 0, last30Days: 0 }}
      loadError
    /></div>;
  }
  return <div className="space-y-6">{settingsPanel}{testPanel}{workStatusPanel}{recoveryPanel}{previewPanel}<SubscriberListClient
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
  /></div>;
}
