"use client";

import { useState } from "react";
import type { UrlObject } from "node:url";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDateTime } from "@/lib/format";
import { AdminTable } from "@/components/admin/table";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import type { NewsletterSubscriptionListItem, NewsletterSubscriptionStatus } from "@/modules/newsletter";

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
}>;

const STATUS_META: ReadonlyArray<{
  value: NewsletterSubscriptionStatus;
  label: string;
  badgeClass: string;
}> = [
  { value: "PENDING", label: "待確認", badgeClass: "border-accent/60 bg-accent/15 text-primary" },
  { value: "CONFIRMED", label: "已確認", badgeClass: "border-green-600/30 bg-green-50 text-green-800" },
  { value: "UNSUBSCRIBED", label: "已取消", badgeClass: "border-line bg-base-100 text-base-300" },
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
  return value ? formatDateTime(new Date(value)) : "—";
}

/** 唯讀生命週期名單：URL filters、aggregate counts、複製與可重試錯誤。 */
export function NewsletterSubscriptionListClient({
  items,
  filters,
  pagination,
  counts,
  growth,
  loadError = false,
}: Props) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<string | null>(null);
  const queryParams = {
    ...(filters.search ? { q: filters.search } : {}),
    status: filters.status,
    pageSize: String(pagination.pageSize),
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.18em] text-base-300">Newsletter</p>
          <h1 className="font-display text-3xl text-primary">訂閱生命週期</h1>
        </div>
        <form method="get" className="flex flex-wrap items-end gap-2" aria-label="訂閱者搜尋">
          <label className="grid gap-1 text-sm font-semibold text-primary">
            搜尋姓名或 Email
            <input
              name="q"
              type="search"
              aria-label="搜尋姓名或 Email"
              defaultValue={filters.search}
              placeholder="搜尋姓名或 Email..."
              className="min-h-11 rounded-xl border border-control bg-white px-4 py-2 text-base"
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
                className={`flex min-h-11 items-center justify-between rounded-xl border px-4 py-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple/50 focus-visible:ring-offset-2 ${
                  selected
                    ? "border-primary bg-primary text-white shadow-card"
                    : "border-line bg-white text-primary hover:border-primary/40"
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
          <p className="rounded-xl border border-line bg-white p-4 font-semibold text-primary">
            近 7 天確認 {growth.last7Days} 位
          </p>
          <p className="rounded-xl border border-line bg-white p-4 font-semibold text-primary">
            近 30 天確認 {growth.last30Days} 位
          </p>
        </div>
      ) : null}

      {feedback ? <AdminFeedback tone="success" message={feedback} /> : null}

      <div className="rounded-2xl border border-line bg-white p-4 shadow-card sm:p-6">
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
                <th className="px-4 py-3">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const meta = statusMeta(item.status);
                return (
                  <tr key={item.id} className="border-t border-line align-top">
                    <td className="px-4 py-3">
                      <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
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
                    <td className="px-4 py-3">
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={`複製 ${item.email} Email`}
                        onClick={async () => {
                          await navigator.clipboard.writeText(item.email);
                          setFeedback(`已複製「${item.email}」。`);
                        }}
                      >
                        複製 Email
                      </Button>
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
    </div>
  );
}
