"use client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ARTICLE_TODO_LABELS, UNCATEGORIZED_KEY } from "@/modules/traffic-reports/client";
import { readAllArticlesFilters, trafficHref, type TrafficParams } from "./traffic-params";

export function AllArticlesFilters({ params, categories }: { params: TrafficParams; categories: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const filters = readAllArticlesFilters(params);
  return <form role="search" className="flex max-w-full min-w-0 flex-wrap items-end gap-3" onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    router.push(trafficHref(params, { tab: "articles", q: String(data.get("q") ?? "").trim() || undefined, type: String(data.get("type") ?? "") || undefined,
      category: String(data.get("category") ?? "") || undefined, issue: String(data.get("issue") ?? "") || undefined, post: undefined }) as never, { scroll: false });
  }}>
    <label className="max-w-full min-w-0">搜尋關鍵字<input type="search" name="q" defaultValue={filters.q} className="admin-input block max-w-full min-w-0 text-base" /></label>
    <label className="max-w-full min-w-0">類型<select name="type" defaultValue={filters.type ?? ""} className="admin-input block max-w-full min-w-0 text-base"><option value="">全部</option><option value="ARTICLE">文章</option><option value="CASE">實戰案例</option></select></label>
    <label className="max-w-full min-w-0">分類<select name="category" defaultValue={filters.category ?? ""} className="admin-input block max-w-full min-w-0 text-base"><option value="">全部分類</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}<option value={UNCATEGORIZED_KEY}>未分類</option></select></label>
    <label className="max-w-full min-w-0">待處理<select name="issue" defaultValue={filters.issue ?? ""} className="admin-input block max-w-full min-w-0 text-base"><option value="">全部項目</option>{Object.entries(ARTICLE_TODO_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <Button type="submit" size="sm">套用</Button>
    <Button type="button" variant="secondary" size="sm" onClick={() => router.push(trafficHref(params, { tab: "articles", q: undefined, type: undefined, category: undefined, issue: undefined, post: undefined }) as never, { scroll: false })}>清除</Button>
  </form>;
}
