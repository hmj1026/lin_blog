import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { MoveButtons } from "../homepage/move-buttons";
import { focus } from "./field";

export function SortableList<T extends { id: string }>({
  items, prefix, firstField, unit, limit, title, addLabel, create, onChange, renderItem,
}: {
  items: T[];
  prefix: "items" | "prompts";
  /** 每一筆的第一個欄位；新增或移除後焦點移到這裡。 */
  firstField: string;
  unit: "項" | "則";
  limit: number;
  title: string;
  addLabel: string;
  create: () => T;
  onChange: (items: T[]) => void;
  renderItem: (item: T, index: number) => React.ReactNode;
}) {
  function remove(index: number) {
    flushSync(() => onChange(items.filter((_, i) => i !== index)));
    focus(items.length > 1 ? `${prefix}.${Math.min(index, items.length - 2)}.${firstField}` : `${prefix}-add`);
  }
  function add() {
    flushSync(() => onChange([...items, create()]));
    focus(`${prefix}.${items.length}.${firstField}`);
  }
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-primary">{title}</h2>
      {items.map((item, index) => (
        <div key={item.id} className="admin-card space-y-3 p-4">
          {renderItem(item, index)}
          <div className="flex flex-wrap gap-2">
            <MoveButtons name={`第 ${index + 1} ${unit}`} items={items} index={index} onChange={onChange} />
            <Button type="button" size="sm" variant="secondary" aria-label={`移除第 ${index + 1} ${unit}`}
              onClick={() => remove(index)}>
              移除
            </Button>
          </div>
        </div>
      ))}
      <Button id={`tool-${prefix}-add`} type="button" variant="secondary" disabled={items.length >= limit} onClick={add}>
        {addLabel}
      </Button>
    </section>
  );
}
