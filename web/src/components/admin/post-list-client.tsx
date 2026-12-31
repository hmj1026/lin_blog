"use client";

import type { PostType } from "@/modules/posts";
import { contentPath } from "@/lib/utils/url";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { StatusBadge } from "@/components/admin/status-badge";
import { formatTaipeiDateTime } from "@/lib/format";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { AdminTable } from "@/components/admin/table";
import { Pagination } from "@/components/pagination";
import type { AdminPostListParams } from "@/modules/posts";
import { UNCATEGORIZED_CATEGORY } from "@/modules/posts/client";
import { requestErrorMessage } from "@/lib/api-client";

function displayPath(path: string) {
  try {
    return decodeURIComponent(path);
  } catch (error) {
    if (!(error instanceof URIError)) throw error;
    return path;
  }
}

type Post = {
  id: string;
  slug: string;
  title: string;
  type: PostType;
  status: string;
  featured: boolean;
  allowRawHtml: boolean;
  showRawHtmlToc: boolean;
  updatedAt: string;
  publishedAt: string | null;
  deletedAt: string | null;
  categories: { name: string }[];
  tags: { name: string }[];
  /** 案例的產業名稱。 */
  industry?: string | null;
  /** 排程時間到了卻沒有發布的原因。 */
  publishBlockedReason?: string | null;
  hasPendingChanges?: boolean;
};

const VIEWS = {
  ARTICLE: { title: "文章列表", noun: "文章", path: "/admin/posts", create: "新增文章", back: "返回文章" },
  CASE: { title: "實戰案例", noun: "案例", path: "/admin/cases", create: "新增案例", back: "返回案例" },
} as const;

type BatchItem = { id: string; ok: boolean; error?: "not-applicable" | "failed" | "blocked"; reason?: string; warning?: string };

type PostListClientProps = {
  /** 列表只含一種類型；決定標題、入口與篩選項目。 */
  kind?: PostType;
  industries?: Array<{ id: string; name: string }>;
  canManageIndustries?: boolean;
  canViewAnalytics?: boolean;
  posts: Post[];
  pagination?: { page: number; pageSize: number; total: number; totalPages: number };
  filters?: AdminPostListParams;
  categories?: Array<{ id: string; name: string }>;
  tags?: Array<{ id: string; name: string }>;
  selectionKey?: string;
};

const defaultFilters: AdminPostListParams = {
  deleted: false,
  sort: "updated-desc",
  page: 1,
  pageSize: 20,
};

/** 建立保留目前篩選條件的分頁 query。 */
function toQueryParams(filters: AdminPostListParams): Record<string, string> {
  return Object.fromEntries(Object.entries({
    q: filters.query,
    industry: filters.industryId,
    status: filters.status,
    category: filters.categoryId,
    tag: filters.tagId,
    featured: filters.featured === undefined ? undefined : String(filters.featured),
    pending: filters.pending ? "true" : undefined,
    view: filters.deleted ? "trash" : undefined,
    sort: filters.sort,
    pageSize: String(filters.pageSize),
  }).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

export function PostListClient({
  canViewAnalytics = false, posts,
  pagination = { page: 1, pageSize: 20, total: posts.length, totalPages: 1 },
  filters = defaultFilters,
  categories = [],
  tags = [],
  selectionKey = "default",
  kind = "ARTICLE",
  industries = [],
  canManageIndustries = false,
}: PostListClientProps) {
  const router = useRouter();
  const view = VIEWS[kind];
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [previousSelectionKey, setPreviousSelectionKey] = useState(selectionKey);
  const [loading, setLoading] = useState(false);
  const [pendingBatchDelete, setPendingBatchDelete] = useState(false);
  const [pendingSingleDelete, setPendingSingleDelete] = useState<Post | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; message: string } | null>(null);

  if (selectionKey !== previousSelectionKey) {
    setPreviousSelectionKey(selectionKey);
    setSelected(new Set());
  }

  const toggleAll = () => {
    setSelected(selected.size === posts.length ? new Set() : new Set(posts.map((post) => post.id)));
  };

  const toggleOne = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  /** 執行批次操作並保留失敗項目，避免成功／失敗被單一 count 掩蓋。 */
  const handleBatch = async (action: "publish" | "draft" | "delete") => {
    if (selected.size === 0) return;
    if (action === "delete" && !pendingBatchDelete) {
      setPendingBatchDelete(true);
      return;
    }

    setLoading(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/posts/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, postIds: Array.from(selected) }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "操作失敗");
      const results = (json.data?.results ?? []) as BatchItem[];
      // 不符發布條件的原因與發布後的提醒逐篇列出
      const details = results.filter((result) => result.reason || result.warning)
        .map((result) => `${posts.find((post) => post.id === result.id)?.title ?? result.id}：${result.reason ?? result.warning}`);
      // 依 API 回傳三分：已達目標狀態（not-applicable）視為「略過」而非失敗，僅真正失敗保留勾選。
      const failed = results.filter((result) => !result.ok && result.error !== "not-applicable").map((result) => result.id);
      const skipped = results.filter((result) => !result.ok && result.error === "not-applicable").length;
      const changed = results.filter((result) => result.ok).length;
      setSelected(new Set(failed));
      if (results.length === 0) {
        setFeedback({ tone: "success", message: json.data?.message || `已完成 ${json.data?.count ?? selected.size} 篇文章。` });
      } else {
        const parts = [`成功 ${changed} 篇`];
        if (skipped > 0) parts.push(`略過 ${skipped} 篇`);
        if (failed.length > 0) parts.push(`失敗 ${failed.length} 篇；失敗項目仍保持選取`);
        setFeedback({ tone: failed.length > 0 ? "error" : "info", message: [`${parts.join("，")}。`, ...details].join(" ") });
      }
      router.refresh();
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "操作失敗") });
    } finally {
      setLoading(false);
      setPendingBatchDelete(false);
    }
  };

  /** 執行單篇快速狀態更新。 */
  const patchPost = async (post: Post, payload: Record<string, boolean>, successMessage: string) => {
    setLoading(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/posts/${post.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "操作失敗");
      setFeedback({ tone: "success", message: successMessage });
      router.refresh();
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "操作失敗") });
    } finally {
      setLoading(false);
    }
  };

  /** 確認後軟刪除單篇文章。 */
  const deleteSingle = async () => {
    if (!pendingSingleDelete) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/posts/${pendingSingleDelete.id}`, { method: "DELETE" });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "刪除失敗");
      setFeedback({ tone: "success", message: `已將「${pendingSingleDelete.title}」移至垃圾桶。` });
      setPendingSingleDelete(null);
      router.refresh();
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "刪除失敗") });
      setPendingSingleDelete(null);
    } finally {
      setLoading(false);
    }
  };

  const allSelected = posts.length > 0 && selected.size === posts.length;
  const queryParams = toQueryParams(filters);

  return (
    <div className="space-y-4">
      {feedback ? <AdminFeedback tone={feedback.tone} message={feedback.message} /> : null}
      <AdminPageHeader title={view.title} actions={<>
          {kind === "ARTICLE" ? <Link href="/admin/cases" className={buttonStyles({ variant: "secondary" })}>實戰案例</Link> : null}
          {canManageIndustries ? <Link href="/admin/cases/industries" className={buttonStyles({ variant: "secondary" })}>產業管理</Link> : null}
          {canViewAnalytics ? <Link href="/admin/analytics" className={buttonStyles({ variant: "secondary" })}>流量分析</Link> : null}
          <Link href="/admin/import-export" className={buttonStyles({ variant: "secondary" })}>匯入／匯出</Link>
          <Link href={filters.deleted ? view.path : `${view.path}?view=trash`} className={buttonStyles({ variant: "secondary" })}>
            {filters.deleted ? view.back : "垃圾桶"}
          </Link>
          <Link href={`${view.path}/new`} className={buttonStyles({ variant: "primary" })}>{view.create}</Link>
      </>} />

      <form method="get" className="grid gap-3 admin-card p-4 sm:grid-cols-2 lg:grid-cols-4" aria-label={`${view.noun}篩選`}>
        {/* key：清除篩選後讓欄位回到網址上的值；「清除」連結不重新掛載，焦點不遺失 */}
        <div key={new URLSearchParams(queryParams).toString()} className="contents">
        <label className="grid min-w-0 gap-1 text-sm font-semibold">搜尋{view.noun}<input name="q" type="search" defaultValue={filters.query} placeholder="標題或 slug" className="w-full min-w-0 admin-input" /></label>
        {kind === "CASE" ? (
          <label className="grid min-w-0 gap-1 text-sm font-semibold">產業<select name="industry" defaultValue={filters.industryId ?? ""} className="w-full min-w-0 admin-input"><option value="">全部</option>{industries.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        ) : null}
        <label className="grid min-w-0 gap-1 text-sm font-semibold">狀態<select name="status" defaultValue={filters.status ?? ""} className="w-full min-w-0 admin-input"><option value="">全部</option><option value="DRAFT">草稿</option><option value="PUBLISHED">已發佈</option><option value="SCHEDULED">已排程</option></select></label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold">分類<select name="category" defaultValue={filters.categoryId ?? ""} className="w-full min-w-0 admin-input"><option value="">全部</option><option value={UNCATEGORIZED_CATEGORY}>未分類</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold">標籤<select name="tag" defaultValue={filters.tagId ?? ""} className="w-full min-w-0 admin-input"><option value="">全部</option>{tags.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold">精選<select name="featured" defaultValue={filters.featured === undefined ? "" : String(filters.featured)} className="w-full min-w-0 admin-input"><option value="">全部</option><option value="true">僅精選</option><option value="false">非精選</option></select></label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold">未發布的變更<select name="pending" defaultValue={filters.pending ? "true" : ""} className="w-full min-w-0 admin-input"><option value="">全部</option><option value="true">僅有變更的{view.noun}</option></select></label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold">排序<select name="sort" defaultValue={filters.sort} className="w-full min-w-0 admin-input"><option value="updated-desc">最近更新</option><option value="created-desc">最近建立</option><option value="published-desc">最近發布</option><option value="title-asc">標題 A–Z</option></select></label>
        </div>
        <input type="hidden" name="view" value={filters.deleted ? "trash" : ""} />
        <div className="flex items-end gap-2 self-end"><Button type="submit">套用</Button><Link href={filters.deleted ? `${view.path}?view=trash` : view.path} className={buttonStyles({ variant: "ghost" })}>清除</Link></div>
      </form>

      {selected.size > 0 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-accent-500 bg-accent-500/10 px-4 py-3">
          <span className="text-sm font-semibold">已選取 {selected.size} 篇文章</span>
          {!filters.deleted ? <><Button onClick={() => handleBatch("publish")} disabled={loading} size="sm">批次發佈</Button><Button onClick={() => handleBatch("draft")} disabled={loading} size="sm" variant="secondary">設為草稿</Button><Button onClick={() => handleBatch("delete")} disabled={loading} size="sm" variant="danger">批次刪除</Button></> : null}
          <Button onClick={() => setSelected(new Set())} variant="ghost" size="sm">取消選取</Button>
        </div>
      ) : null}

      <p className="text-sm text-base-300">共 {pagination.total} 篇</p>
      <AdminTable stickyActions ariaLabel={kind === "CASE" ? "實戰案例資料表" : "文章列表資料表"}
        className="admin-card [--actions-width:13rem]"
        tableClassName="w-full table-fixed min-w-[59rem] [&_th]:px-2 [&_th]:py-3">
        <thead className="bg-base-100 text-left text-base-300">
          <tr>
            <th className="w-9"><input type="checkbox" aria-label="選取本頁全部文章" checked={allSelected} onChange={toggleAll} /></th>
            <th className="w-[3.75rem] md:w-12">精選</th>
            <th className="min-w-[16rem]">標題</th>
            <th className="w-28">{kind === "CASE" ? "產業 / 標籤" : "分類 / 標籤"}</th>
            <th className="w-[5.25rem]">狀態</th>
            <th className="w-48">時間</th>
            <th className="w-[var(--actions-width)]">動作</th>
          </tr>
        </thead>
        <tbody>
          {posts.map((post) => {
            const href = contentPath(post.slug, post.type);
            const path = displayPath(href);
            const star = post.featured ? "★" : "☆";
            const starClass = post.featured ? "text-xl text-warning" : "text-xl text-base-300";
            return (
              <tr key={post.id} className={`border-t border-line ${selected.has(post.id) ? "bg-accent-500/5" : ""}`}>
                <td className="px-2 py-3"><input type="checkbox" aria-label={`選取文章「${post.title}」`} checked={selected.has(post.id)} onChange={() => toggleOne(post.id)} /></td>
                <td className="px-2 py-3">
                  {filters.deleted ? <span aria-hidden="true" className={starClass}>{star}</span> : (
                    <button type="button" aria-pressed={post.featured} className={`${starClass} inline-flex min-h-11 min-w-11 items-center justify-center md:inline-block md:min-h-0 md:min-w-0`}
                      aria-label={post.featured ? `取消精選「${post.title}」` : `設為精選「${post.title}」`}
                      onClick={() => patchPost(post, { featured: !post.featured }, "精選狀態已更新")}
                      disabled={loading}>{star}</button>
                  )}
                </td>
                <td className="min-w-[16rem] px-2 py-3 font-semibold text-primary">
                  {filters.deleted
                    ? <span title={post.title} className="line-clamp-2 break-words">{post.title}</span>
                    : <Link title={post.title} className="line-clamp-2 break-words hover:underline" href={`${view.path}/${post.id}`}>{post.title}</Link>}
                  <div className="flex flex-wrap gap-2">
                    {post.hasPendingChanges ? <StatusBadge tone="warning">有未發布的變更</StatusBadge> : null}
                    {post.allowRawHtml ? <StatusBadge>Raw HTML</StatusBadge> : null}
                  </div>
                  {post.publishBlockedReason && !filters.deleted
                    ? <p className="text-xs font-semibold text-warning">排程未發布：{post.publishBlockedReason}</p>
                    : null}
                  <div className="text-xs font-normal text-base-300">
                    {post.status === "PUBLISHED" && !filters.deleted
                      ? <Link className="block truncate hover:underline" title={path} href={href} target="_blank" rel="noopener noreferrer" aria-label={`檢視 ${path}（開新分頁）`}>檢視 {path}（開新分頁）</Link>
                      : <span className="block truncate" title={path}>{path}</span>}
                  </div>
                </td>
                <td className="break-words px-2 py-3 text-base-300">{kind === "CASE" ? post.industry ?? "未選產業" : post.categories.map((item) => item.name).join("、")}{" / "}{post.tags.map((item) => item.name).join("、")}</td>
                <td className="px-2 py-3"><StatusBadge tone={post.status === "PUBLISHED" ? "success" : post.status === "SCHEDULED" ? "info" : "neutral"}>{post.status === "PUBLISHED" ? "已發佈" : post.status === "SCHEDULED" ? "已排程" : "草稿"}</StatusBadge></td>
                <td className="whitespace-nowrap px-2 py-3 text-xs text-base-300">
                  <div>發布 <span>{post.publishedAt ? formatTaipeiDateTime(new Date(post.publishedAt)) : "未發布"}</span></div>
                  <div>更新 <span>{formatTaipeiDateTime(new Date(post.updatedAt))}</span></div>
                </td>
                <td className="px-2 py-3"><div className="flex items-center gap-2">{filters.deleted ? <Button variant="secondary" size="sm" onClick={() => patchPost(post, { restore: true }, `已復原「${post.title}」。`)}>復原</Button> : <><Button variant="outline" size="sm" onClick={() => window.open(`/api/preview?slug=${encodeURIComponent(post.slug)}`, "_blank", "noopener,noreferrer")}>預覽</Button><Link href={`${view.path}/${post.id}`} className={buttonStyles({ variant: "secondary", size: "sm" })}>編輯</Link><Button variant="danger" size="sm" onClick={() => setPendingSingleDelete(post)}>刪除</Button></>}</div></td>
              </tr>
            );
          })}
          {posts.length === 0 ? <tr><td colSpan={7} className="px-4 py-6 text-center text-base-300">{filters.deleted ? "垃圾桶目前是空的。" : "找不到符合的文章。"}</td></tr> : null}
        </tbody>
      </AdminTable>

      <Pagination currentPage={pagination.page} totalPages={pagination.totalPages} baseUrl={view.path}queryParams={queryParams} />
      <ConfirmationDialog open={pendingBatchDelete} title={`確認批次刪除${view.noun}`} description={`即將刪除 ${selected.size} 篇${view.noun}，之後可從垃圾桶復原。`} confirmLabel="確認刪除" pending={loading} onConfirm={() => handleBatch("delete")} onCancel={() => setPendingBatchDelete(false)} />
      <ConfirmationDialog open={Boolean(pendingSingleDelete)} title={`確認刪除${view.noun}`}description={pendingSingleDelete ? `將「${pendingSingleDelete.title}」移至垃圾桶？之後可從垃圾桶復原。` : ""} confirmLabel="移至垃圾桶" pending={loading} onConfirm={deleteSingle} onCancel={() => setPendingSingleDelete(null)} />
    </div>
  );
}
