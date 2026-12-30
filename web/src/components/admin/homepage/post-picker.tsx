import { useEffect, useId, useRef, useState } from "react";
import { getApiErrorMessage, isApiSuccess, parseApiResponse } from "@/lib/api-client";
import { Button } from "@/components/ui/button";

export type Article = { id: string; title: string };
type SearchResult = { items: Article[]; totalPages: number };

const SEARCH_FAILED = "文章搜尋失敗，請稍後重試";

async function searchPosts(query: string, page: number): Promise<{ data: SearchResult } | { error: string }> {
  try {
    const params = new URLSearchParams({ query: query.trim(), page: String(page) });
    const response = await fetch(`/api/site-appearance/featured-posts?${params}`);
    const json = await parseApiResponse<SearchResult>(response);
    return isApiSuccess(response, json) ? { data: json.data } : { error: getApiErrorMessage(json, SEARCH_FAILED) };
  } catch (error) {
    console.warn(SEARCH_FAILED, error);
    return { error: SEARCH_FAILED };
  }
}

/** 選一篇公開文章；開啟時先列出最新文章，已選的文章不可重複選取。 */
export function PostPicker({ label, selectedIds, onPick, onCancel }: {
  label: string; selectedIds: string[]; onPick: (article: Article) => void; onCancel: () => void;
}) {
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResult & { page: number; query: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);

  const latest = useRef(0);
  const list = useRef<HTMLUListElement>(null);

  function show(outcome: Awaited<ReturnType<typeof searchPosts>>, keyword: string, page: number) {
    if ("error" in outcome) setError(outcome.error);
    else setResult({ ...outcome.data, page, query: keyword });
    setBusy(false);
  }

  async function search(keyword: string, page: number) {
    // 後送出的搜尋優先，較慢回來的舊結果不蓋過它
    const request = ++latest.current;
    setBusy(true);
    setError("");
    const outcome = await searchPosts(keyword, page);
    if (request === latest.current) show(outcome, keyword, page);
  }

  /** 翻到頭尾時按鈕會消失，焦點改放到清單。 */
  async function turnPage(page: number) {
    await search(result?.query ?? "", page);
    list.current?.focus();
  }

  useEffect(() => {
    let active = true;
    void searchPosts("", 1).then((outcome) => { if (active && latest.current === 0) show(outcome, "", 1); });
    return () => { active = false; };
  }, []);

  return (
    <div role="group" aria-label={label} className="w-full space-y-3 border-t border-line pt-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="grow">
          <label htmlFor={inputId}>文章關鍵字</label>
          <input id={inputId} type="search" value={query} autoFocus onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void search(query, 1);
            }} />
        </div>
        <Button type="button" variant="secondary" onClick={() => search(query, 1)}>搜尋文章</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>取消</Button>
      </div>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <p role="status" className="text-base-300">
        {busy ? "載入文章中…" : result && !result.items.length ? "沒有符合的公開文章" : ""}
      </p>
      {result && (
        <>
          <ul ref={list} tabIndex={-1} aria-label="文章清單" className="max-h-72 space-y-1 overflow-y-auto">
            {result.items.map((article) => {
              const selected = selectedIds.includes(article.id);
              return (
                <li key={article.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 break-words">{article.title}</span>
                  <Button type="button" size="sm" variant="secondary" className="shrink-0" aria-label={`${selected ? "已選" : "選擇"}${article.title}`}
                    disabled={busy || selected} onClick={() => onPick(article)}>
                    {selected ? "已選" : "選擇"}
                  </Button>
                </li>
              );
            })}
          </ul>
          <div className="flex gap-2">
            {result.page > 1 && <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => turnPage(result.page - 1)}>上一頁</Button>}
            {result.page < result.totalPages && <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => turnPage(result.page + 1)}>下一頁</Button>}
          </div>
        </>
      )}
    </div>
  );
}
