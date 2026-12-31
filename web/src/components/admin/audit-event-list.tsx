import Link from "next/link";
import { StatusBadge, type StatusTone } from "@/components/admin/status-badge";
import { formatTaipeiDateTime } from "@/lib/format";
import { AUDIT_LEVEL_LABELS, type AuditLevel, type AuditListItem } from "@/modules/audit";

const LEVEL_TONES: Record<AuditLevel, StatusTone> = { high: "danger", medium: "warning", low: "neutral" };

/** 原始代號與摘要，供查問題時使用。 */
function TechnicalDetails({ event }: { event: AuditListItem }) {
  const rows = [
    ["動作", event.action], ["內容類型", event.resourceType], ["內容識別碼", event.resourceId], ["操作者識別碼", event.actorId],
    ...Object.entries(event.summary).map(([key, value]) => [key, Array.isArray(value) ? value.join("、") : String(value)]),
  ];
  return (
    <details className="text-xs text-base-300">
      <summary className="inline-flex min-h-11 cursor-pointer items-center underline underline-offset-4 md:min-h-8">技術細節</summary>
      <dl className="grid gap-x-3 gap-y-1 pb-2 sm:grid-cols-[auto_1fr]">
        {rows.map(([key, value]) => (
          <div key={key} className="contents">
            <dt className="font-semibold">{key}</dt>
            <dd className="min-w-0 break-all font-mono">{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

/** 每筆依序顯示等級、時間、操作者、做了什麼與對象；窄螢幕直接換行，不需要左右捲動。 */
export function AuditEventList({ items }: { items: AuditListItem[] }) {
  return (
    <ul aria-label="活動紀錄清單" className="divide-y divide-line border-y border-line">
      {items.map((event) => (
        <li key={event.id} className="space-y-1 py-3 text-sm text-primary">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusBadge tone={LEVEL_TONES[event.level]}>{AUDIT_LEVEL_LABELS[event.level]}風險</StatusBadge>
            <time dateTime={event.createdAt.toISOString()} className="text-base-300">{formatTaipeiDateTime(event.createdAt)}</time>
            <span className="break-all font-semibold">{event.actorName}</span>
          </div>
          <p className="break-words">{event.description}</p>
          <p className="break-all text-base-300">
            對象：{event.target.href ? (
              <Link href={event.target.href as never} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 md:min-h-8">{event.target.label}</Link>
            ) : event.target.label}
          </p>
          <TechnicalDetails event={event} />
        </li>
      ))}
    </ul>
  );
}
