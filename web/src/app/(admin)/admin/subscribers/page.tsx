import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { IRREVERSIBLE_NOTICES, IrreversibleNotice } from "@/components/admin/irreversible-notice";
import { NewsletterBackfillPreviewClient } from "@/components/admin/newsletter-backfill-preview-client";
import { NewsletterRecoveryClient } from "@/components/admin/newsletter-recovery-client";
import { NewsletterTestClient } from "@/components/admin/newsletter-test-client";
import { NewsletterSettingsClient } from "@/components/admin/newsletter-settings-client";
import { NewsletterWorkStatus } from "@/components/admin/newsletter-work-status";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { sessionHasPermission } from "@/lib/rbac";
import { NewsletterSubscriptionListClient } from "@/components/admin/newsletter-subscription-list-client";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { newsletterQueries, siteSettingsQueries } from "@/lib/server-queries";
import { logger } from "@/lib/logger";
import { DEFAULT_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE, normalizeNewsletterSubscriptionStatus, ONLINE_RETENTION_DAYS, MAX_NEWSLETTER_SEARCH_LENGTH } from "@/modules/newsletter/client";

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
 * 且不得渲染任何訂閱關係資料。
 */
export default async function AdminSubscribersPage({ searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return <AdminAccessDenied />;
  if (!sessionHasPermission(session, "subscribers:view")) return <AdminAccessDenied />;

  const settingsPromise = siteSettingsQueries.getNewsletterSettings().catch(() => {
    logger.error("admin.subscribers.settings_load_failed", { code: "QUERY_FAILED" });
    return null;
  });
  const workStatusPromise = newsletterQueries.getDeliveryStatus().catch(() => {
    logger.error("admin.subscribers.delivery_status_failed", { code: "QUERY_FAILED" });
    return null;
  });
  const testStatusPromise = newsletterQueries.getAdministrationStatus().catch(() => {
    logger.error("admin.subscribers.test_status_failed", { code: "QUERY_FAILED" });
    return null;
  });
  const recoveryPromise = newsletterQueries.listRecoveryItems().catch(() => {
    logger.error("admin.subscribers.recovery_failed", { code: "QUERY_FAILED" });
    return null;
  });
  const query = (await searchParams) ?? {};
  const search = first(query.q)?.trim().slice(0, MAX_NEWSLETTER_SEARCH_LENGTH) || undefined;
  const status = normalizeNewsletterSubscriptionStatus(first(query.status));
  const page = positiveInteger(first(query.page), 1);
  const pageSize = positiveInteger(first(query.pageSize), DEFAULT_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE);

  let data:
    | {
        result: Awaited<ReturnType<typeof newsletterQueries.listSubscriptions>>;
        counts: Awaited<ReturnType<typeof newsletterQueries.countSubscriptionsByStatus>>;
        growth: Awaited<ReturnType<typeof newsletterQueries.countSubscriberGrowth>>;
      }
    | null = null;
  try {
    const [result, counts, growth] = await Promise.all([
      newsletterQueries.listSubscriptions({ search, status, page, pageSize }),
      newsletterQueries.countSubscriptionsByStatus(),
      newsletterQueries.countSubscriberGrowth(),
    ]);
    data = { result, counts, growth };
  } catch {
    logger.error("admin.subscribers.page_load_failed", { code: "QUERY_FAILED" });
    data = null;
  }

  const settings = await settingsPromise;
  const canSend = sessionHasPermission(session, "subscribers:send");
  const canExport = sessionHasPermission(session, "exports:download");
  const canErase = sessionHasPermission(session, "subscribers:configure");

  return <div className="space-y-6">
    <AdminPageHeader title="電子報" />
    {settings
      ? <NewsletterSettingsClient initialSettings={settings} canConfigure={sessionHasPermission(session, "subscribers:configure")} />
      : <p role="alert">設定暫時無法讀取。<a href="/admin/subscribers" className="underline">重新載入</a></p>}
    <NewsletterTestClient initialStatus={await testStatusPromise} canSend={canSend} />
    <NewsletterWorkStatus status={await workStatusPromise} />
    <NewsletterRecoveryClient initialItems={await recoveryPromise} canSend={canSend} />
    <NewsletterBackfillPreviewClient canSend={canSend} />
    {settings ? <IrreversibleNotice>{IRREVERSIBLE_NOTICES.pendingRetention(ONLINE_RETENTION_DAYS, settings.newsletterRetentionDays)}</IrreversibleNotice> : null}
    {data ? <NewsletterSubscriptionListClient
      items={data.result.items.map((item) => ({
        ...item,
        createdAt: item.createdAt.toISOString(),
        requestedAt: item.requestedAt.toISOString(),
        confirmedAt: item.confirmedAt?.toISOString() ?? null,
        lastUnsubscribedAt: item.lastUnsubscribedAt?.toISOString() ?? null,
      }))}
      filters={{ search: search ?? "", status: data.result.status }}
      pagination={{ page: data.result.page, pageSize: data.result.pageSize, total: data.result.total, totalPages: data.result.totalPages }}
      counts={data.counts}
      growth={data.growth}
      canExport={canExport}
      canErase={canErase}
    /> :<NewsletterSubscriptionListClient
      items={[]}
      filters={{ search: search ?? "", status: "CONFIRMED" }}
      pagination={{ page: 1, pageSize: DEFAULT_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE, total: 0, totalPages: 1 }}
      counts={{ PENDING: 0, CONFIRMED: 0, UNSUBSCRIBED: 0 }}
      growth={{ last7Days: 0, last30Days: 0 }}
      loadError
    />}
  </div>;
}
