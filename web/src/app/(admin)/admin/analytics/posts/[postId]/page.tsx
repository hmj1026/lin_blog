import { AdminPageHeader } from "@/components/admin/admin-page-header";
import Link from "next/link";
import { getSession } from "@/lib/auth";
import { sessionHasPermission } from "@/lib/rbac";
import { redirect } from "next/navigation";
import { analyticsQueries } from "@/lib/server-queries";
import { buildAnalyticsDateRange, DEVICE_TYPES, describeTrafficSource, isDeviceType, maskIpAddress, UNRECORDED_SOURCE, type DeviceType } from "@/modules/analytics";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { first, parseDate } from "@/lib/admin-search-params";
import { formatTaipeiDate, formatTaipeiDateTime, formatTaipeiDateTimeInput, parseTaipeiDateTimeInput } from "@/lib/format";
import { DaysFilter } from "@/components/admin/days-filter";
import { Field } from "@/components/admin/field";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { AdminTable } from "@/components/admin/table";
import { AppliedFilters } from "@/components/admin/traffic/applied-filters";
import { deviceLabel } from "@/components/admin/traffic/traffic-format";
import { DAY_OPTIONS } from "@/components/admin/traffic/traffic-params";
import { ViewRecordsSummary } from "@/components/admin/traffic/view-records-summary";
import { postPath } from "@/lib/utils/url";

type Props = {
  params: Promise<{ postId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

/** 收在「更多篩選條件」裡的參數；網址帶有其中一項時展開。 */
const ADVANCED_FILTERS = ["from", "to", "ip", "ua", "ref"];
const PERIOD_PARAMS = ["days", "from", "to", "date", "page"];
/** 手機上各列固定欄寬，展開技術資訊時該格換到下一行並佔滿整列，不必橫向捲動。 */
const RECORD_ROW = "max-md:grid max-md:grid-cols-[6rem_minmax(0,1fr)_3rem_4.5rem]";

export default async function AdminPostEventBrowserPage({ params, searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return <AdminAccessDenied />;
  if (!sessionHasPermission(session, "analytics:view_sensitive")) return <AdminAccessDenied />;

  const { postId } = await params;
  const sp: Record<string, string> = Object.fromEntries(
    Object.entries((await searchParams) ?? {}).flatMap(([key, value]) => {
      const single = first(value)?.trim();
      return single ? [[key, single]] : [];
    })
  );

  const now = new Date();
  const range = buildAnalyticsDateRange({ days: Number(sp.days) > 0 ? Number(sp.days) : 7, now });
  const customFrom = parseTime(sp.from);
  const customTo = parseTime(sp.to, true);
  const dayStart = parseDate(sp.date);
  const dayEnd = parseDate(sp.date, true);
  // 選了日期時，取它與期間重疊的範圍
  const periodFrom = customFrom ?? range.since;
  const from = dayStart && dayStart > periodFrom ? dayStart : periodFrom;
  const to = dayEnd && (!customTo || dayEnd < customTo) ? dayEnd : customTo;
  const noOverlap = dayStart
    ? (customFrom || customTo ? "日期與起訖時間沒有重疊" : "日期不在所選期間內")
    : "起始時間晚於結束時間";

  const deviceType = parseDeviceType(sp.deviceType);
  const ipMode = sp.ipMode === "equals" ? "equals" as const : "contains" as const;
  const page = Math.max(1, Number(sp.page ?? "1") || 1);
  const pageSize = Math.min(100, Math.max(1, Number(sp.pageSize ?? "50") || 50));

  const post = await analyticsQueries.getPostSummary(postId);
  if (!post || post.deletedAt) redirect("/admin/analytics");

  const conditions = { postId, from, to, deviceType, source: sp.source, ipMode, ip: sp.ip, userAgent: sp.ua, referer: sp.ref };
  const [summary, { total, events, page: safePage, totalPages }] = await Promise.all([
    analyticsQueries.summarizePostViewEvents(conditions),
    analyticsQueries.listPostViewEvents({ ...conditions, page, pageSize }),
  ]);

  const basePath = `/admin/analytics/posts/${postId}`;
  /** 保留目前條件並套用變更，回到第一頁；undefined 代表移除該條件。 */
  const hrefOf = (changes: Record<string, string | undefined>) => {
    const next: Record<string, string | undefined> = { ...sp, page: undefined, ...changes };
    const entries = Object.entries(next).filter((entry): entry is [string, string] => Boolean(entry[1]));
    return `${basePath}?${new URLSearchParams(entries)}`;
  };
  const sourceName = (source: string | null) => describeTrafficSource(source === UNRECORDED_SOURCE ? null : source);
  const applied = [
    sp.source && { keys: ["source"], label: `來源 ${sourceName(sp.source)}` },
    deviceType && { keys: ["deviceType"], label: `裝置 ${deviceLabel(deviceType.toLowerCase())}` },
    dayStart && { keys: ["date"], label: `日期 ${sp.date}` },
    customFrom && { keys: ["from"], label: `起始時間 ${formatTaipeiDateTime(customFrom)}` },
    customTo && { keys: ["to"], label: `結束時間 ${formatTaipeiDateTime(customTo)}` },
    sp.ip && { keys: ["ip", "ipMode"], label: `IP ${ipMode === "equals" ? "等於" : "包含"} ${sp.ip}` },
    sp.ua && { keys: ["ua"], label: `User-Agent 包含 ${sp.ua}` },
    sp.ref && { keys: ["ref"], label: `上一頁包含 ${sp.ref}` },
  ].filter((item) => typeof item === "object");
  // 換期間時，原本指定的時間不再適用
  const keptOnDaysChange = Object.fromEntries(Object.entries(sp).filter(([key]) => !PERIOD_PARAMS.includes(key)));

  return (
    <div className="space-y-6">
      <AdminPageHeader title="訪客瀏覽明細" description={`${post.title}（/${post.slug}）`} actions={<>
          <Link
            href="/admin/analytics"
            className={buttonStyles({ variant: "ghost", size: "sm" })}
          >
            返回流量分析
          </Link>
          <a
            href={postPath(post.slug)}
            target="_blank"
            rel="noreferrer"
            className={buttonStyles({ variant: "outline", size: "sm" })}
          >
            查看文章 <span aria-hidden="true">↗</span>
          </a>
      </>} />

      <div className="admin-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <DaysFilter baseUrl={basePath} currentDays={range.days} options={DAY_OPTIONS} extraParams={keptOnDaysChange} />
          <p className="text-sm text-base-300">{from > (to ?? now) ? noOverlap : `${formatTaipeiDate(from)} 至 ${formatTaipeiDate(to ?? now)}`}</p>
        </div>

        <AppliedFilters current={JSON.stringify(sp)}>
          <span className="text-base-300">已套用的條件：{applied.length === 0 ? "無" : null}</span>
          {applied.map(({ keys, label }) => (
            <Link
              key={keys[0]}
              href={hrefOf(Object.fromEntries(keys.map((key) => [key, undefined]))) as never}
              scroll={false}
              className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border border-line bg-base-100 px-4 py-1.5 font-semibold text-primary hover:border-primary/40 md:min-h-0"
            >
              <span className="min-w-0 break-all"><span className="sr-only">取消篩選：</span>{label}</span>
              <span aria-hidden="true">×</span>
            </Link>
          ))}
          {/* 一律顯示，清除後焦點不遺失 */}
          <Link href={`${basePath}?days=${range.days}` as never} scroll={false} className="inline-flex min-h-11 items-center px-2 text-purple underline underline-offset-4 md:min-h-0">
            全部清除
          </Link>
        </AppliedFilters>

        <details open={ADVANCED_FILTERS.some((key) => sp[key])}>
          <summary className="cursor-pointer py-2 text-sm font-semibold text-primary">更多篩選條件</summary>
        <form className="mt-2 grid gap-3 md:grid-cols-2 lg:grid-cols-3" method="get" aria-label="瀏覽明細篩選">
          <input type="hidden" name="days" value={String(range.days)} />
          {/* key：清除篩選後讓欄位回到網址上的值 */}
          <div key={JSON.stringify(sp)} className="contents">
          {sp.source ? <input type="hidden" name="source" value={sp.source} /> : null}
          {sp.date ? <input type="hidden" name="date" value={sp.date} /> : null}
          <Field label="起始時間（台北時間）" htmlFor="view-from">
            <input id="view-from" name="from" type="datetime-local" {...timeField(customFrom)} className="w-full min-w-0 admin-input" />
          </Field>
          <Field label="結束時間（台北時間）" htmlFor="view-to">
            <input id="view-to" name="to" type="datetime-local" {...timeField(customTo)} className="w-full min-w-0 admin-input" />
          </Field>
          <Field label="裝置" htmlFor="view-device">
            <select id="view-device" name="deviceType" defaultValue={deviceType ?? ""} className="w-full admin-input">
              <option value="">全部</option>
              {DEVICE_TYPES.map((v) => (
                <option key={v} value={v}>
                  {deviceLabel(v.toLowerCase())}
                </option>
              ))}
            </select>
          </Field>
          <Field label="IP" htmlFor="view-ip">
            <div className="flex gap-2">
              <select name="ipMode" aria-label="IP 比對方式" defaultValue={ipMode} className="admin-input">
                <option value="contains">包含</option>
                <option value="equals">等於</option>
              </select>
              <input id="view-ip" name="ip" defaultValue={sp.ip ?? ""} className="w-full min-w-0 admin-input" placeholder="1.2.3.4" />
            </div>
          </Field>
          <Field label="User-Agent 包含" htmlFor="view-ua">
            <input id="view-ua" name="ua" defaultValue={sp.ua ?? ""} className="w-full admin-input" placeholder="Chrome" />
          </Field>
          <Field label="上一頁網址包含" htmlFor="view-ref">
            <input id="view-ref" name="ref" defaultValue={sp.ref ?? ""} className="w-full admin-input" placeholder="google" />
          </Field>
          <Field label="每頁筆數" htmlFor="view-page-size">
            <select id="view-page-size" name="pageSize" defaultValue={String(pageSize)} className="w-full admin-input">
              {[25, 50, 100].map((n) => (
                <option key={n} value={String(n)}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          </div>
          <div className="flex items-end">
            <Button type="submit" variant="primary">
              套用篩選
            </Button>
          </div>
        </form>
        </details>
      </div>

      <ViewRecordsSummary summary={summary} hrefOf={hrefOf} />

      <section id="records" aria-labelledby="records-title" className="scroll-mt-20 space-y-3">
        <h2 id="records-title" className="text-lg font-semibold text-primary">逐筆資料（共 {total} 筆）</h2>
      <AdminTable ariaLabel="訪客瀏覽明細資料表" className="admin-card" tableClassName="min-w-full max-md:[&_td]:px-2 max-md:[&_th]:px-2">
          <thead className="bg-base-100 text-left text-base-300">
            <tr className={RECORD_ROW}>
              <th className="px-4 py-3">時間</th>
              <th className="px-4 py-3">來源</th>
              <th className="px-4 py-3">裝置</th>
              <th className="px-4 py-3">技術資訊</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id} className={`border-t border-line align-top ${RECORD_ROW}`}>
                <td className="px-4 py-3 text-base-300">{formatTaipeiDateTime(e.viewedAt)}</td>
                <td className="px-4 py-3 font-semibold text-primary">{sourceName(e.source)}</td>
                <td className="px-4 py-3 whitespace-nowrap text-primary">{deviceLabel(e.deviceType.toLowerCase())}</td>
                <td className="px-4 py-1 max-md:has-[details[open]]:col-span-full">
                  <details>
                    <summary className="cursor-pointer whitespace-nowrap py-3 text-base-300 md:py-2">展開<span className="sr-only"> {formatTaipeiDateTime(e.viewedAt)} 的技術資訊</span></summary>
                    <dl className="grid min-w-52 gap-2 pb-2 text-xs">
                      {[["IP（已遮蔽）", maskIpAddress(e.ip)], ["User-Agent", e.userAgent || "—"], ["上一頁", e.referer ?? "—"]].map(([label, value]) => (
                        <div key={label}>
                          <dt className="text-base-300">{label}</dt>
                          <dd className="break-all text-primary">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                </td>
              </tr>
            ))}
            {events.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-base-300">
                  沒有逐筆資料
                </td>
              </tr>
            )}
          </tbody>
      </AdminTable>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm font-semibold">
        <div className="text-base-300">
          第 <span className="text-primary">{safePage}</span> / <span className="text-primary">{totalPages}</span> 頁
        </div>
        <div className="flex items-center gap-2">
          <PagerLink disabled={safePage <= 1} href={`${hrefOf({ page: String(safePage - 1) })}#records`} label="上一頁" />
          <PagerLink disabled={safePage >= totalPages} href={`${hrefOf({ page: String(safePage + 1) })}#records`} label="下一頁" />
        </div>
      </div>
      </section>
    </div>
  );
}

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

/** 沒有時區的值為台北時間，作為結束時間時涵蓋該分鐘或該秒；帶時區的舊連結照原值。 */
function parseTime(value: string | undefined, isEnd = false) {
  if (!value) return undefined;
  const day = parseDate(value, isEnd);
  if (day) return day;
  const local = LOCAL_TIME.exec(value);
  const date = local ? parseTaipeiDateTimeInput(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return local && isEnd ? new Date(date.getTime() + (local[1] ? 999 : 59_999)) : date;
}

/** 整分鐘的起點與終點不顯示秒數；有秒數時須放寬 step，瀏覽器才接受送出。 */
function timeField(date: Date | undefined) {
  if (!date) return { defaultValue: "" };
  const value = formatTaipeiDateTimeInput(date);
  const wholeMinute = [0, 59_999].includes(date.getTime() % 60_000);
  return wholeMinute ? { defaultValue: value.slice(0, 16) } : { defaultValue: value, step: 1 };
}

function parseDeviceType(value: string | undefined) {
  if (!value) return undefined;
  if (!isDeviceType(value)) return undefined;
  return value satisfies DeviceType;
}

function PagerLink({ href, label, disabled }: { href: string; label: string; disabled: boolean }) {
  if (disabled) {
    return (
      <span className={buttonStyles({ variant: "outline", size: "sm", className: "opacity-50 cursor-not-allowed" })}>
        {label}
      </span>
    );
  }
  return (
    <Link href={href as never} className={buttonStyles({ variant: "outline", size: "sm" })}>
      {label}
    </Link>
  );
}
