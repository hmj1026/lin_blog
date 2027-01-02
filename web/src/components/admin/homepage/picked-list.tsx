import { Button } from "@/components/ui/button";
import { MoveButtons } from "./move-buttons";

/** `open` 為 false 的項目不能新挑選，已挑選的仍列出，名稱由呼叫端標明原因。 */
export type Choice = { id: string; name: string; open: boolean };

/** 首頁區塊要列出的項目：挑選、排序與移除。 */
export function PickedList({ legend, ids, choices, max, emptyHint, missingName, noneText, onChange }: {
  legend: string;
  ids: string[];
  choices: Choice[];
  max: number;
  /** 沒有指定時前台顯示什麼。 */
  emptyHint: string;
  /** 清單裡找不到的項目。 */
  missingName: string;
  noneText: string;
  onChange: (ids: string[]) => void;
}) {
  const names = new Map(choices.map(({ id, name }) => [id, name]));
  const open = choices.filter((choice) => choice.open);
  return (
    <fieldset className="space-y-2">
      <legend>{legend}（最多 {max} 項）</legend>
      {!ids.length && <p className="text-base-300">{emptyHint}</p>}
      <ol className="space-y-2">
        {ids.map((id, index) => {
          const name = names.get(id) ?? missingName;
          return (
            <li key={id} className="flex flex-wrap items-center gap-2 rounded-lg bg-base-50 p-2">
              <span className="mr-auto break-all">{name}</span>
              <MoveButtons name={name} items={ids} index={index} onChange={onChange} />
              <Button type="button" size="sm" variant="ghost" aria-label={`移除${name}`}
                onClick={() => onChange(ids.filter((item) => item !== id))}>移除</Button>
            </li>
          );
        })}
      </ol>
      {open.map(({ id, name }) => (
        <label key={id}>
          <input type="checkbox" checked={ids.includes(id)} disabled={!ids.includes(id) && ids.length >= max}
            onChange={(e) => onChange(e.target.checked ? [...ids, id] : ids.filter((item) => item !== id))} />
          <span>{name}</span>
        </label>
      ))}
      {!open.length && <p className="text-base-300">{noneText}</p>}
    </fieldset>
  );
}
