"use client";

import { useState } from "react";
import { useHydrated } from "@/hooks/use-hydrated";
import { checklistProgress } from "@/modules/tools/client";
import type { ChecklistItem } from "@/modules/tools/client";
import { useDelayedText } from "./use-delayed-text";

const ItemText = ({ item }: { item: ChecklistItem }) => (
  <span>{item.important && <><span className="tool-tag">重要</span>{" "}</>}{item.text}</span>
);

export function Checklist({ items }: { items: ChecklistItem[] }) {
  const [checked, setChecked] = useState<string[]>([]);
  const [edited, setEdited] = useState(false);
  const hydrated = useHydrated();
  const { percentage, reminders } = checklistProgress(items, checked);
  const summary = reminders.length ? `完成度 ${percentage}%，尚餘 ${reminders.length} 項` : "完成度 100%，全部檢查完了";
  const announcement = useDelayedText(edited ? summary : "");
  return (
    <div className="tool-checklist">
      <div className="tool-split">
        <ul className="tool-split-main">
          {items.map((item) => (
            <li key={item.id}>
              <label>
                <input
                  type="checkbox"
                  disabled={!hydrated}
                  checked={checked.includes(item.id)}
                  onChange={(event) => {
                    setChecked(event.target.checked ? [...checked, item.id] : checked.filter((id) => id !== item.id));
                    setEdited(true);
                  }}
                />
                <ItemText item={item} />
              </label>
            </li>
          ))}
        </ul>
        <div className="tool-result">
          <div className="tool-result-primary">
            <span>完成度</span>
            <p>{percentage}%</p>
          </div>
          {reminders.length ? (
            <>
              <p className="tool-reminders-title">尚未完成</p>
              <ul className="tool-reminders">
                {reminders.map((item) => <li key={item.id}><ItemText item={item} /></li>)}
              </ul>
            </>
          ) : <p className="tool-verdict">全部檢查完了。可以繼續下一步。</p>}
        </div>
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</p>
    </div>
  );
}
