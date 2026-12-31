import { useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import type { CategoryPurpose } from "@/modules/posts";
import { MoveButtons } from "./move-buttons";
import { PostPicker, type Article } from "./post-picker";

export type Category = { id: string; name: string; purpose: CategoryPurpose; active: boolean };
export type Post = Article & { readable: boolean };
type Selection = { ids: string[]; onChange: (ids: string[]) => void };

const MAX_FEATURED = 3;

/** 保留失效項目的原始順序，讓管理者逐項移除。 */
function SelectedCategories({ ids, onChange, names, sortable }: Selection & {
  names: Map<string, { name: string; available: boolean }>; sortable: boolean;
}) {
  return (
    <ol className="space-y-2">
      {ids.map((id, index) => {
        const item = names.get(id);
        if (!sortable && item?.available) return null;
        const name = item?.name ?? "已不存在的分類";
        return (
          <li key={id} className="flex flex-wrap items-center gap-2 rounded-lg bg-base-50 p-2">
            <span className="mr-auto break-all">{name}</span>
            {!item?.available && <span className="text-danger">目前不會顯示</span>}
            {sortable && <MoveButtons name={name} items={ids} index={index} onChange={onChange} />}
            <Button type="button" size="sm" variant="ghost" aria-label={`移除${name}`}
              onClick={() => onChange(ids.filter(value => value !== id))}>移除</Button>
          </li>
        );
      })}
    </ol>
  );
}

/** 勾選清單只列可用分類，已選清單仍可辨認停用或改用途的分類。 */
export function Categories({ categories, purpose, sortable, ids, onChange }: Selection & { categories: Category[]; purpose: CategoryPurpose; sortable: boolean }) {
  const names = new Map(categories.map(c => [c.id, { name: c.name, available: c.active && c.purpose === purpose }]));
  return (
    <fieldset className="space-y-2">
      <legend>分類（未選取代表全部）</legend>
      <div className="flex flex-wrap gap-4">
        {categories.filter(c => names.get(c.id)?.available).map(({ id, name }) => (
          <label key={id}><input type="checkbox" checked={ids.includes(id)} disabled={!ids.includes(id) && ids.length >= 30}
            onChange={e => onChange(e.target.checked ? [...ids, id] : ids.filter(value => value !== id))} /> {name}</label>
        ))}
      </div>
      <SelectedCategories ids={ids} onChange={onChange} sortable={sortable} names={names} />
    </fieldset>
  );
}

/** 精選文章的排序、更換與移除；第一篇用於大圖。 */
export function Featured({ posts, ids, onChange, extra, backfill = false }: Selection & {
  posts: Post[]; extra: (id: string, name: string) => ReactNode;
  /** 版型會以最新文章補上空缺的位置。 */
  backfill?: boolean;
}) {
  const [names, setNames] = useState(() => new Map(posts.map(post => [post.id, { name: post.title, available: post.readable }])));
  // 正在選文章的位置；等於篇數時為新增
  const [choosing, setChoosing] = useState<number | null>(null);
  const root = useRef<HTMLFieldSetElement>(null);
  const shown = ids.filter((id) => names.get(id)?.available).length;

  /** 清單收合後，焦點回到同一位置的按鈕；加滿三篇後沒有加入按鈕，改到最後一篇。 */
  function close(update?: () => void) {
    const position = choosing;
    flushSync(() => { update?.(); setChoosing(null); });
    const triggers = root.current?.querySelectorAll<HTMLElement>("[data-choose]");
    if (triggers && position !== null) triggers[Math.min(position, triggers.length - 1)]?.focus();
  }

  const change = (next: string[]) => { setChoosing(null); onChange(next); };

  function picker(position: number, label: string) {
    return choosing === position && (
      <PostPicker label={label} selectedIds={ids} onCancel={() => close()} onPick={({ id, title }: Article) => close(() => {
        setNames((previous) => new Map(previous).set(id, { name: title, available: true }));
        onChange(ids.toSpliced(position, 1, id));
      })} />
    );
  }

  return (
    <fieldset ref={root} className="space-y-3">
      <legend>精選文章（{ids.length}／{MAX_FEATURED} 篇）</legend>
      <ol className="space-y-2">
        {ids.map((id, index) => {
          const item = names.get(id);
          const name = item?.name ?? "已不存在的文章";
          return (
            <li key={id} className="flex flex-wrap items-center gap-2 rounded-lg bg-base-50 p-2">
              {backfill ? <strong>位置 {index + 1}</strong> : !index && <strong>大圖</strong>}
              <span className="mr-auto break-all">{name}</span>
              {!item?.available && <span className="text-danger">{backfill ? "原文章已下架" : "目前不會顯示"}</span>}
              {!item?.available && backfill && <span className="w-full text-warning">前台暫以最新文章補位。</span>}
              <Button type="button" size="sm" variant="secondary" data-choose aria-label={`更換文章：${name}`} aria-expanded={choosing === index}
                onClick={() => setChoosing(choosing === index ? null : index)}>更換文章</Button>
              <MoveButtons name={name} items={ids} index={index} onChange={change} />
              <Button type="button" size="sm" variant="ghost" aria-label={`移除${name}`}
                onClick={() => change(ids.filter(value => value !== id))}>移除</Button>
              {picker(index, `更換${name}`)}
              {extra(id, name)}
            </li>
          );
        })}
      </ol>
      {ids.length < MAX_FEATURED ? (
        <div className="space-y-3">
          <Button type="button" size="sm" variant="secondary" data-choose aria-expanded={choosing === ids.length}
            onClick={() => setChoosing(choosing === ids.length ? null : ids.length)}>加入文章</Button>
          {picker(ids.length, "加入文章")}
        </div>
      ) : <p className="text-base-300">已滿三篇。要換文章請按「更換文章」，不必先移除。</p>}
      {!backfill && shown === 0 && <p className="text-warning">沒有可公開的精選文章，前台不會顯示這個區塊。</p>}
      {!backfill && shown > 0 && shown < MAX_FEATURED && <p className="text-warning">精選文章不足三篇，目前只會顯示 {shown} 篇。</p>}
    </fieldset>
  );
}
