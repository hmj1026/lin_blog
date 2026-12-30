import Link from "next/link";
import { AdminTable } from "@/components/admin/table";
import type { ChannelSummary } from "@/modules/traffic-reports/client";
import { BarRow } from "./bar-row";
import { channelLabel, formatCount, formatPercent } from "./traffic-format";
import { trafficHref, type TrafficParams } from "./traffic-params";

/** 本期與前期的圖例。 */
function PeriodLegend() {
  return (
    <div className="flex items-center gap-4 text-xs text-base-300">
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-3 rounded-sm bg-brand" />本期</span>
      <span className="flex items-center gap-1.5"><span className="h-1 w-3 rounded-sm bg-control/50" />前期</span>
    </div>
  );
}

function SourceTable({ channel }: { channel: ChannelSummary }) {
  return (
    <AdminTable ariaLabel={`${channelLabel(channel.channel)}的來源明細`} className="mb-3">
      <thead className="bg-base-100 text-left text-base-300">
        <tr>
          <th className="px-3 py-2">來源</th>
          <th className="px-3 py-2 text-right">進站</th>
          <th className="px-3 py-2 text-right">前期</th>
          <th className="px-3 py-2 text-right">互動率</th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {channel.sources.map((source) => (
          <tr key={source.name} className="border-t border-line">
            <td className="px-3 py-2 break-all" title={source.details.join("、")}>{source.name}</td>
            <td className="px-3 py-2 text-right font-semibold text-primary">{formatCount(source.sessions)}</td>
            <td className="px-3 py-2 text-right text-base-300">{formatCount(source.previous)}</td>
            <td className="px-3 py-2 text-right">{formatPercent(source.engagementRate)}</td>
          </tr>
        ))}
      </tbody>
    </AdminTable>
  );
}

type ChannelBreakdownProps = {
  channels: ChannelSummary[];
  params: TrafficParams;
  /** 儀表板不在原地展開，點選後開啟流量分析並套用該管道。 */
  onDashboard?: boolean;
};

/** 各管道的本期與前期；點選後展開來源明細，並讓其他區塊只看該管道。 */
export function ChannelBreakdown({ channels, params, onDashboard = false }: ChannelBreakdownProps) {
  const max = Math.max(...channels.flatMap(({ sessions, previous }) => [sessions, previous]), 0);
  const total = channels.reduce((sum, { sessions }) => sum + sessions, 0);

  return (
    <section aria-labelledby="traffic-channels" className="admin-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="traffic-channels" className="text-lg font-semibold text-primary">{onDashboard ? "讀者從哪裡來" : "流量管道"}</h2>
          <p className="text-sm text-base-300">{onDashboard ? "點管道看來源明細" : "點開管道看來源明細，下方的趨勢與文章也會只看該管道"}</p>
        </div>
        <PeriodLegend />
      </div>
      <ul className="mt-3">
        {channels.map((channel) => {
          const expanded = params.channel === channel.channel;
          return (
            <li key={channel.channel}>
              <Link
                href={trafficHref(params, { channel: expanded ? undefined : channel.channel }) as never}
                scroll={onDashboard}
                aria-expanded={onDashboard ? undefined : expanded}
                className={`block min-h-11 rounded-lg px-2 py-2.5 hover:bg-base-100 ${expanded ? "bg-base-100" : ""}`}
              >
                <BarRow
                  label={channelLabel(channel.channel)}
                  title={`本期 ${formatCount(channel.sessions)} 次，前期 ${formatCount(channel.previous)} 次`}
                  value={channel.sessions}
                  previous={channel.previous}
                  max={max}
                  total={total}
                />
              </Link>
              {expanded ? <SourceTable channel={channel} /> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
