import { formatCount, formatShare } from "./traffic-format";

type BarRowProps = {
  label: string;
  note?: string;
  title?: string;
  value: number;
  /** 提供時在下方多畫一條前期長條。 */
  previous?: number;
  /** 長條滿格的數值，同一組必須相同。 */
  max: number;
  /** 計算占比的總數。 */
  total: number;
};

const width = (value: number, max: number) => ({ width: `${max ? (value / max) * 100 : 0}%` });

/** 一列橫條：名稱、長條、次數與占比；數字以文字顯示，不只靠長度。 */
export function BarRow({ label, note, title, value, previous, max, total }: BarRowProps) {
  return (
    <span className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-3 text-sm" title={title}>
      <span className="min-w-0 break-words text-primary">
        {label}
        {note ? <span className="block text-xs text-base-300">{note}</span> : null}
      </span>
      <span aria-hidden="true" className="grid gap-0.5">
        <span className="h-2.5 rounded-r bg-brand" style={width(value, max)} />
        {previous === undefined ? null : <span className="h-1 rounded-r bg-control/50" style={width(previous, max)} />}
      </span>
      <span className="min-w-20 text-right tabular-nums">
        <span className="font-semibold text-primary">{formatCount(value)}</span>{" "}
        <span className="text-xs text-base-300">{formatShare(value, total)}</span>
        {previous === undefined ? null : <span className="sr-only">，前期 {formatCount(previous)} 次</span>}
      </span>
    </span>
  );
}
