"use client";

import { useState } from "react";
import { useHydrated } from "@/hooks/use-hydrated";
import { checklistProgress } from "@/modules/tools/client";
import type { ChecklistItem } from "@/modules/tools/client";

export function Checklist({ items }: { items: ChecklistItem[] }) {
  const [checked, setChecked] = useState<string[]>([]);
  const hydrated = useHydrated();
  const progress = checklistProgress(items, checked);
  return (
    <div className="tool-checklist">
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <label>
              <input
                type="checkbox"
                disabled={!hydrated}
                checked={checked.includes(item.id)}
                onChange={(event) => setChecked(event.target.checked
                  ? [...checked, item.id]
                  : checked.filter((id) => id !== item.id))}
              />
              <span>{item.important && "重要："}{item.text}</span>
            </label>
          </li>
        ))}
      </ul>
      <div aria-live="polite">
        <p className="tool-checklist-progress">完成度 <span>{progress.percentage}%</span></p>
        {progress.reminders.length ? (
          <>
            <p className="tool-checklist-reminders">尚未完成</p>
            <ul>
              {progress.reminders.map((item) => (
                <li key={item.id}>{item.important && "重要："}{item.text}</li>
              ))}
            </ul>
          </>
        ) : <p>全部檢查完了。可以繼續下一步。</p>}
      </div>
    </div>
  );
}
