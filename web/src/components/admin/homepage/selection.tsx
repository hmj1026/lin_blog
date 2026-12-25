import { useState, type ReactNode } from "react";
import { getApiErrorMessage, isApiSuccess, parseApiResponse } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import type { CategoryPurpose } from "@/modules/posts";
import { MoveButtons } from "./move-buttons";

export type Category = { id: string; name: string; purpose: CategoryPurpose; active: boolean };
type Article = { id: string; title: string };
export type Post = Article & { readable: boolean };
type SearchResult = { items: Article[]; totalPages: number };
type Selection = { ids: string[]; onChange: (ids: string[]) => void };

const MAX_FEATURED = 3;

/** 保留失效項目的原始順序，讓管理者逐項移除。 */
function Selected({ ids, onChange, names, featured, sortable, extra }: Selection & {
  names: Map<string, { name: string; available: boolean }>; featured?: boolean; sortable: boolean;
  extra?: (id: string, name: string) => ReactNode;
}) {
  return (
    <ol className="space-y-2">
      {ids.map((id, index) => {
        const item = names.get(id);
        if (!sortable && item?.available) return null;
        const name = item?.name ?? (featured ? "已不存在的文章" : "已不存在的分類");
        return (
          <li key={id} className="flex flex-wrap items-center gap-2 rounded-lg bg-base-50 p-2">
            {featured && !index && <strong>大圖</strong>}
            <span className="mr-auto break-all">{name}</span>
            {!item?.available && <span className="text-danger">目前不會顯示</span>}
            {sortable && <MoveButtons name={name} items={ids} index={index} onChange={onChange} />}
            <Button type="button" size="sm" variant="ghost" aria-label={`移除${name}`}
              onClick={() => onChange(ids.filter(value => value !== id))}>移除</Button>
            {extra?.(id, name)}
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
      <Selected ids={ids} onChange={onChange} sortable={sortable} names={names} />
    </fieldset>
  );
}

/** 保留跨頁選取的文章標題，第一篇用於大圖。 */
export function Featured({ posts, ids, onChange, extra }: Selection & {
  posts: Post[]; extra?: (id: string, name: string) => ReactNode;
}) {
  const [names, setNames] = useState(() => new Map(posts.map(post => [post.id, { name: post.title, available: post.readable }])));
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResult & { page: number }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  /** 搜尋結果僅供加入文章，換頁不影響既有選取。 */
  async function search(page: number) {
    setBusy(true);
    setError("");
    const fallback = "文章搜尋失敗，請稍後重試";
    try {
      const params = new URLSearchParams({ query: query.trim(), page: String(page) });
      const res = await fetch(`/api/site-appearance/featured-posts?${params}`);
      const json = await parseApiResponse<SearchResult>(res);
      if (!isApiSuccess(res, json)) {
        setError(getApiErrorMessage(json, fallback));
        return;
      }
      setResult({ ...json.data, page });
    } catch {
      setError(fallback);
    } finally {
      setBusy(false);
    }
  }

  const shown = ids.filter((id) => names.get(id)?.available).length;

  return (
    <fieldset disabled={busy} className="space-y-3">
      <legend>精選文章（最多三篇）</legend>
      <Selected ids={ids} onChange={onChange} names={names} sortable featured extra={extra} />
      {shown === 0 && <p className="text-warning">沒有可公開的精選文章，前台不會顯示這個區塊。</p>}
      {shown > 0 && shown < MAX_FEATURED && <p className="text-warning">精選文章不足三篇，目前只會顯示 {shown} 篇。</p>}
      <div className="flex items-end gap-2">
        <label>文章關鍵字<input type="search" value={query} onChange={e => { setQuery(e.target.value); setResult(undefined); }}
          onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); if (query.trim()) void search(1); } }} /></label>
        <Button type="button" variant="secondary" disabled={!query.trim()} onClick={() => search(1)}>搜尋文章</Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {result && <div className="space-y-2">
        {!result.items.length && <p>這一頁沒有符合的公開文章</p>}
        {result.items.map(({ id, title }) => (
          <div key={id} className="flex items-center justify-between gap-2">{title}
            <Button type="button" size="sm" variant="secondary" aria-label={`加入${title}`} disabled={ids.length >= 3 || ids.includes(id)}
              onClick={() => { setNames(new Map(names).set(id, { name: title, available: true })); onChange([...ids, id]); }}>
              {ids.includes(id) ? "已加入" : "加入"}
            </Button>
          </div>
        ))}
        {result.page > 1 && <Button variant="secondary" type="button" onClick={() => search(result.page - 1)}>上一頁</Button>}
        {result.page < result.totalPages && <Button variant="secondary" type="button" onClick={() => search(result.page + 1)}>下一頁</Button>}
      </div>}
    </fieldset>
  );
}
