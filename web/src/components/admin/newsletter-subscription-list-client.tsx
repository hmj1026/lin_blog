"use client";

import { useState } from "react";
import type { UrlObject } from "node:url";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatTaipeiDateTime } from "@/lib/format";
import { StatusBadge, type StatusTone } from "@/components/admin/status-badge";
import { AdminTable } from "@/components/admin/table";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import type { NewsletterSubscriptionListItem, NewsletterSubscriptionStatus } from "@/modules/newsletter";
import { NEWSLETTER_STATUS_LABELS, newsletterPlacementLabel } from "@/modules/newsletter/client";
import { CsvExportButton } from "@/components/admin/csv-export-button";
import { IRREVERSIBLE_NOTICES } from "@/components/admin/irreversible-notice";
import { SubscriberEraseDialog } from "@/components/admin/subscriber-erase-dialog";
import { useHydrated } from "@/hooks/use-hydrated";

/** 安全名單 DTO 序列化後的形狀，日期以 ISO 字串傳入 client。 */
type SubscriptionRow = Readonly<
  Omit<NewsletterSubscriptionListItem, "createdAt" | "requestedAt" | "confirmedAt" | "lastUnsubscribedAt"> & {
    createdAt: string;
    requestedAt: string;
    confirmedAt: string | null;
    lastUnsubscribedAt: string | null;
  }
>;
type Props = Readonly<{
  items: readonly SubscriptionRow[];
  filters: { search: string; status: NewsletterSubscriptionStatus };
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  counts: Record<NewsletterSubscriptionStatus, number>;
  growth: { last7Days: number; last30Days: number };
  loadError?: boolean;
  /** 具匯出權限；伺服器另行檢查。 */
  canExport?: boolean;
  /** 具訂閱設定權限，可依當事人要求永久刪除；伺服器另行檢查。 */
  canErase?: boolean;
}>;

const STATUS_META: ReadonlyArray<{
  value: NewsletterSubscriptionStatus;
  label: string;
  tone: StatusTone;
}> = [
  { value: "PENDING", label: NEWSLETTER_STATUS_LABELS.PENDING, tone: "warning" },
  { value: "CONFIRMED", label: NEWSLETTER_STATUS_LABELS.CONFIRMED, tone: "success" },
  { value: "UNSUBSCRIBED", label: NEWSLETTER_STATUS_LABELS.UNSUBSCRIBED, tone: "neutral" },
];

/** 取得狀態的可見名稱與不只靠顏色辨識的 badge 樣式。 */
function statusMeta(status: NewsletterSubscriptionStatus) {
  return STATUS_META.find((item) => item.value === status) ?? STATUS_META[0];
}

/** 建立保留搜尋與 pageSize、重設 page 的狀態篩選 URL。 */
function statusHref(status: NewsletterSubscriptionStatus, search: string, pageSize: number): UrlObject {
  return {
    pathname: "/admin/subscribers",
    query: { status, pageSize: String(pageSize), ...(search ? { q: search } : {}) },
  };
}

/** 將 nullable ISO 時間格式化成後台可讀文字。 */
function displayDate(value: string | null): string {
  return value ? formatTaipeiDateTime(new Date(value)) : "—";
}

/** 生命週期名單：URL filters、aggregate counts、複製、匯出、個資刪除與可重試錯誤；不提供修改狀態。 */
export function NewsletterSubscriptionListClient({
  items,
  filters,
  pagination,
  counts,
  growth,
  loadError = false,
  canExport = false,
  canErase = false,
}: Props) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [erasing, setErasing] = useState<SubscriptionRow | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const queryParams = {
    ...(filters.search ? { q: filters.search } : {}),
    status: filters.status,
    pageSize: String(pagination.pageSize),
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-lg font-semibold text-primary">訂閱生命週期</h2>
        <form method="get" className="flex flex-wrap items-end gap-2" aria-label="訂閱者搜尋">
          {/* key：清除或切換篩選後讓欄位回到網址上的值 */}
          <label key={filters.search} className="grid gap-1 text-sm font-semibold text-primary">
            搜尋姓名或 Email
            <input
              name="q"
              type="search"
              aria-label="搜尋姓名或 Email"
              defaultValue={filters.search}
              placeholder="搜尋姓名或 Email..."
              className="min-h-11 admin-input text-base"
            />
          </label>
          <input type="hidden" name="status" value={filters.status} />
          <input type="hidden" name="pageSize" value={pagination.pageSize} />
          <Button type="submit">搜尋</Button>
          <Link
            href={statusHref(filters.status, "", pagination.pageSize)}
            className={buttonStyles({ variant: "ghost" })}
          >
            清除
          </Link>
        </form>
      </div>

      {!loadError ? (
        <nav aria-label="訂閱狀態篩選" className="grid gap-3 sm:grid-cols-3">
          {STATUS_META.map((item) => {
            const selected = item.value === filters.status;
            return (
              <Link
                key={item.value}
                href={statusHref(item.value, filters.search, pagination.pageSize)}
                aria-current={selected ? "page" : undefined}
                className={`flex min-h-11 items-center justify-between rounded-xl border px-4 py-3 text-sm font-semibold transition ${
                  selected
                    ? "border-brand bg-brand text-white shadow-card"
                    : "border-line bg-surface text-primary hover:border-primary/40"
                }`}
              >
                <span>{item.label}</span>
                <span aria-label={`${item.label} ${counts[item.value]} 位`}>{counts[item.value]}</span>
              </Link>
            );
          })}
        </nav>
      ) : null}

      {!loadError ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <p className="rounded-lg border border-line bg-surface p-4 font-semibold text-primary">
            近 7 天確認 {growth.last7Days} 位
          </p>
          <p className="rounded-lg border border-line bg-surface p-4 font-semibold text-primary">
            近 30 天確認 {growth.last30Days} 位
          </p>
        </div>
      ) : null}

      {feedback ? <AdminFeedback {...feedback} /> : null}

      {canExport && !loadError ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <CsvExportButton
            href="/api/admin/subscribers/export"
            body={{ status: filters.status, ...(filters.search ? { q: filters.search } : {}) }}
            title="確認匯出訂閱者名單"
            description={`依目前的狀態與搜尋條件匯出。${IRREVERSIBLE_NOTICES.exportSubscribers}`}
            fallbackFilename="subscribers.csv"
          />
        </div>
      ) : null}

      <div className="admin-card p-4 sm:p-6">
        {loadError ? (
          <AdminFeedback
            tone="error"
            message="系統發生錯誤，請稍後再試"
            retryLabel="重新載入"
            onRetry={() => router.refresh()}
          />
        ) : items.length === 0 ? (
          <div className="flex h-40 items-center justify-center text-base-300">
            {filters.search ? "找不到符合的訂閱紀錄" : `目前沒有${statusMeta(filters.status).label}的紀錄`}
          </div>
        ) : (
          <AdminTable stickyActions className="[--actions-width:10rem]" ariaLabel="訂閱者名單資料表">
            <thead className="bg-base-100 text-left text-base-300">
              <tr>
                <th className="px-4 py-3">狀態</th>
                <th className="px-4 py-3">聯絡資料</th>
                <th className="px-4 py-3">生命週期時間</th>
                <th className="px-4 py-3">同意版本</th>
                <th className="px-4 py-3">訂閱位置</th>
                <th className="px-4 py-3">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const meta = statusMeta(item.status);
                return (
                  <tr key={item.id} className="border-t border-line align-top">
                    <td className="px-4 py-3">
                      <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-primary">{item.name || "未提供"}</p>
                      <p className="mt-1 text-primary">{item.email}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs leading-6 text-base-300">
                      <p>申請：{displayDate(item.requestedAt)}</p>
                      <p>確認：{displayDate(item.confirmedAt)}</p>
                      <p>取消：{displayDate(item.lastUnsubscribedAt)}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-base-300">
                      {item.consentNoticeVersion}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-base-300">
                      {newsletterPlacementLabel(item.placement)}
                    </td>
                    <td className="space-y-2 px-4 py-3">
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={`複製 ${item.email} Email`}
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(item.email);
                            setFeedback({ tone: "success", message: `已複製「${item.email}」。` });
                          } catch {
                            setFeedback({ tone: "error", message: "無法複製 Email，請手動選取。" });
                          }
                        }}
                      >
                        複製 Email
                      </Button>
                      {canErase ? (
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={!hydrated}
                          aria-label={`永久刪除 ${item.email}`}
                          onClick={() => { setFeedback(null); setErasing(item); }}
                        >
                          永久刪除
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </AdminTable>
        )}
        {!loadError ? (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-base-300">
              共 {pagination.total} 筆{statusMeta(filters.status).label}紀錄，第 {pagination.page} / {pagination.totalPages} 頁
            </p>
            <Pagination
              currentPage={pagination.page}
              totalPages={pagination.totalPages}
              baseUrl="/admin/subscribers"
              queryParams={queryParams}
            />
          </div>
        ) : null}
      </div>
      {erasing ? (
        <SubscriberEraseDialog
          subscriber={erasing}
          onClose={(stale) => {
            setErasing(null);
            // 被拒絕代表名單可能已過時
            if (stale) router.refresh();
          }}
          onErased={() => {
            setErasing(null);
            setFeedback({ tone: "success", message: "已永久刪除訂閱者個資。" });
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}
