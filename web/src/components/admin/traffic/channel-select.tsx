"use client";

import { useRouter } from "next/navigation";
import { useHydrated } from "@/hooks/use-hydrated";
import { trafficHref, type TrafficParams } from "./traffic-params";

type ChannelSelectProps = { params: TrafficParams; options: Array<{ value: string; label: string }> };

/** 選擇後立即套用；與「流量管道」清單的連結使用同一個網址參數。 */
export function ChannelSelect({ params, options }: ChannelSelectProps) {
  const router = useRouter();
  const hydrated = useHydrated();
  return (
    <label className="flex items-center gap-2 text-sm font-semibold">
      管道
      <select
        className="admin-input"
        value={params.channel ?? ""}
        disabled={!hydrated}
        onChange={(event) => router.push(trafficHref(params, { channel: event.target.value, post: undefined }) as never, { scroll: false })}
      >
        <option value="">全部管道</option>
        {options.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
  );
}
