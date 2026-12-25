"use client";

import { slugError } from "@/lib/validations/slug.schema";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";
import { useSavedRows } from "@/components/admin/use-saved-rows";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { RevisionHistory } from "@/components/admin/revision-history";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { AdminTable } from "@/components/admin/table";
import { parseApiResponse, isApiSuccess, getApiErrorMessage, requestErrorMessage } from "@/lib/api-client";
import { SlugChangeNotice, TaxonomyUsage } from "@/components/admin/taxonomy-change";
import { tagPath } from "@/lib/utils/url";

type Row = {
  id: string;
  slug: string;
  name: string;
  postCount: number;
  deletedAt: string | null;
  /** 因合併而刪除且仍可撤銷時，為目標的名稱。 */
  mergedInto?: string;
};

export function TagAdminClient({ initialTags }: { initialTags: Row[] }) {
  const [rows, setRows] = useState<Row[]>(initialTags);
  const [newSlug, setNewSlug] = useState("");
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Row | null>(null);
  const [pendingSave, setPendingSave] = useState<Row | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"name-asc" | "usage-desc">("name-asc");
  const [showTrash, setShowTrash] = useState(false);
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({});
  const [pendingUndo, setPendingUndo] = useState<Row | null>(null);
  const [pendingMerge, setPendingMerge] = useState<{ source: Row; target: Row } | null>(null);

  const savedRows = useSavedRows(initialTags, (row) => JSON.stringify([row.name, row.slug]));
  const hasUnsaved = Boolean(newSlug || newName) || rows.some((row) => row.deletedAt == null && savedRows.isChanged(row));
  const unsaved = useUnsavedChanges(hasUnsaved);

  /** 還原單一標籤為上次儲存的內容。 */
  function discard(row: Row) {
    const original = savedRows.original(row.id);
    if (original) setRows((previous) => previous.map((item) => item.id === row.id ? { ...item, name: original.name, slug: original.slug } : item));
  }

  const activeOptions = useMemo(() => rows.filter((row) => row.deletedAt == null), [rows]);
  // 搜尋與排序依已儲存的內容，編輯中列不移動也不消失
  const saved = (row: Row) => savedRows.original(row.id) ?? row;
  const byName = (a: Row, b: Row) => saved(a).name.localeCompare(saved(b).name, "zh-Hant");
  const visibleRows = rows
    .filter((row) => showTrash ? row.deletedAt != null : row.deletedAt == null)
    .filter((row) => !query.trim() || `${saved(row).name} ${saved(row).slug}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .sort((a, b) => sort === "usage-desc" ? b.postCount - a.postCount || byName(a, b) : byName(a, b));

  async function create() {
    setSaving(true);
    setFeedback(null);
    try {
      const error = slugError(newSlug);
      if (error) throw new Error(error);
      const res = await fetch("/api/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: newSlug.trim(), name: newName.trim() }),
      });
      const json = await parseApiResponse<Row>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "新增失敗"));
      setRows((prev) => [{ ...json.data, postCount: 0, deletedAt: null }, ...prev]);
      savedRows.markSaved({ ...json.data, postCount: 0, deletedAt: null });
      setNewSlug("");
      setNewName("");
      setFeedback({ tone: "success", message: "已新增" });
    } catch (error: unknown) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "新增失敗") });
    } finally {
      setSaving(false);
    }
  }

  async function update(row: Row) {
    setSaving(true);
    setFeedback(null);
    try {
      const error = slugError(row.slug);
      if (error) throw new Error(error);
      if (!row.name.trim()) {
        throw new Error("請填寫 slug 與名稱");
      }
      const res = await fetch(`/api/tags/${row.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: row.slug.trim(), name: row.name }),
      });
      const json = await parseApiResponse<Row>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "更新失敗"));
      savedRows.markSaved(row);
      setFeedback({ tone: "success", message: `已更新「${row.name}」` });
    } catch (error: unknown) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "更新失敗") });
    } finally {
      setPendingSave(null);
      setSaving(false);
    }
  }

  const savedSlug = (row: Row) => (savedRows.original(row.id)?.slug ?? row.slug).trim();

  /** 改代稱會影響公開網址，先說明影響再儲存。 */
  function requestSave(row: Row) {
    const invalid = slugError(row.slug) || !row.name.trim();
    if (!invalid && savedSlug(row) !== row.slug.trim()) setPendingSave(row);
    else return update(row);
  }

  async function remove(id: string) {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/tags/${id}`, { method: "DELETE" });
      const json = await parseApiResponse<Row>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "刪除失敗"));
      setRows((prev) => prev.map((r) => (r.id === id ? { ...r, deletedAt: new Date().toISOString() } : r)));
      setFeedback({ tone: "success", message: "已刪除" });
    } catch (error: unknown) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "刪除失敗") });
    } finally {
      setSaving(false);
      setPendingDelete(null);
    }
  }

  async function restore(row: Row) {
    setSaving(true);
    try {
      const res = await fetch(`/api/tags/${row.id}`, { method: "PATCH" });
      const json = await parseApiResponse<{ id: string }>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "復原失敗"));
      setRows((previous) => previous.map((item) => item.id === row.id ? { ...item, deletedAt: null, mergedInto: undefined } : item));
      setFeedback({ tone: "success", message: "已復原標籤" });
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "復原失敗") });
    } finally {
      setSaving(false);
    }
  }

  async function merge() {
    if (!pendingMerge) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/tags/${pendingMerge.source.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mergeIntoId: pendingMerge.target.id }) });
      const json = await parseApiResponse<{ id: string; movedPosts: number }>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "合併失敗"));
      setRows((previous) => previous.map((row) => row.id === pendingMerge.source.id
        ? { ...row, deletedAt: new Date().toISOString(), mergedInto: pendingMerge.target.name }
        : row.id === pendingMerge.target.id ? { ...row, postCount: row.postCount + json.data.movedPosts } : row));
      setFeedback({ tone: "success", message: `已合併 ${json.data.movedPosts} 篇文章關聯` });
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "合併失敗") });
    } finally {
      setPendingMerge(null);
      setSaving(false);
    }
  }

  /** 撤銷合併並回報搬回與略過的篇數。 */
  async function undoMerge() {
    if (!pendingUndo) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/tags/${pendingUndo.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ undoMerge: true }) });
      const json = await parseApiResponse<{ movedPosts: number; skippedPosts: number }>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "撤銷合併失敗"));
      const { movedPosts, skippedPosts } = json.data;
      setRows((previous) => previous.map((row) => row.id === pendingUndo.id ? { ...row, deletedAt: null, mergedInto: undefined } : row));
      setFeedback({
        tone: "success",
        message: `已撤銷合併，搬回 ${movedPosts} 篇文章${skippedPosts ? `；${skippedPosts} 篇在合併後調整過，維持目前標籤` : ""}。使用量會在重新整理後更新。`,
      });
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "撤銷合併失敗") });
    } finally {
      setPendingUndo(null);
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 admin-card p-6">
      <section className="grid gap-3 lg:grid-cols-[1fr_1fr_auto]">
        <label className="grid gap-1 text-sm font-semibold text-primary">
          新標籤 Slug
          <input className="admin-input" placeholder="slug（例如：growth）" value={newSlug} onChange={(e) => setNewSlug(e.target.value)} />
        </label>
        <label className="grid gap-1 text-sm font-semibold text-primary">
          新標籤名稱
          <input className="admin-input" placeholder="名稱（例如：Growth）" value={newName} onChange={(e) => setNewName(e.target.value)} />
        </label>
        <Button className="self-end" type="button" onClick={create} disabled={saving || !newSlug.trim() || !newName.trim()}>
          新增
        </Button>
      </section>

      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm font-semibold">搜尋標籤<input type="search" aria-label="搜尋標籤" value={query} onChange={(event) => setQuery(event.target.value)} className="h-10 admin-input" /></label>
        <label className="grid gap-1 text-sm font-semibold">標籤排序<select aria-label="標籤排序" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="h-10 admin-input"><option value="name-asc">名稱</option><option value="usage-desc">文章數</option></select></label>
        <Button className="h-10 !py-2" type="button" variant="secondary" onClick={() => setShowTrash((value) => !value)}>{showTrash ? "返回標籤" : "垃圾桶"}</Button>
      </div>

      <AdminTable stickyActions className="[--actions-width:15rem]" ariaLabel="標籤管理資料表">
          <thead className="bg-base-100 text-left text-base-300">
            <tr>
              <th className="min-w-[16rem] px-2 py-3">名稱／Slug</th>
              <th className="w-px whitespace-nowrap px-2 py-3">使用量</th>
              <th className="w-[var(--actions-width)] px-2 py-3">動作</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => (
              <tr key={row.id} className="border-t border-line">
                <td className="min-w-[16rem] space-y-2 px-2 py-3">
                  <label className="grid gap-1 text-xs text-base-300">
                    名稱
                    <input
                      className="w-full admin-input"
                      aria-label={`${row.name} 名稱`}
                      value={row.name}
                      onChange={(e) =>
                        setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, name: e.target.value } : r)))
                      }
                    />
                  </label>
                  <label className="grid gap-1 text-xs text-base-300">
                    Slug
                    <input
                      className="w-full admin-input"
                      aria-label={`${row.name} Slug`}
                      value={row.slug}
                      onChange={(e) =>
                        setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, slug: e.target.value } : r)))
                      }
                    />
                  </label>
                  {slugError(row.slug) ? <span role="alert" className="text-sm text-danger">{slugError(row.slug)}</span> : null}
                  {!row.name.trim() ? <span role="alert" className="block text-sm text-danger">請填寫名稱</span> : null}
                </td>
                <td className="w-px whitespace-nowrap px-2 py-3">{row.postCount} 篇文章</td>
                <td className="px-2 py-3">
                  {showTrash ? <div className="grid w-52 justify-items-start gap-2">
                    {row.mergedInto !== undefined ? <>
                      <p className="text-xs text-base-300">已合併至「{row.mergedInto}」</p>
                      <Button variant="secondary" type="button" size="sm" disabled={saving} onClick={() => setPendingUndo(row)} aria-label={`撤銷合併 ${row.name}`}>撤銷合併</Button>
                    </> : null}
                    <Button variant="secondary" type="button" size="sm" disabled={saving} onClick={() => restore(row)} aria-label={`復原 ${row.name}`}>{row.mergedInto !== undefined ? "只復原項目" : "復原"}</Button>
                  </div> : <div className="grid w-52 gap-2">
                    <div className="flex gap-2">
                      <Button type="button" size="sm" variant="secondary" disabled={saving} onClick={() => requestSave(row)}>
                        儲存
                      </Button>
                      {savedRows.isChanged(row) ? <Button type="button" size="sm" variant="ghost" disabled={saving} aria-label={`取消編輯 ${savedRows.original(row.id)?.name}`} onClick={() => unsaved.requestDiscard(() => discard(row))}>取消</Button> : null}
                      <Button type="button" size="sm" variant="danger" disabled={saving} onClick={() => setPendingDelete(row)}>
                        刪除
                      </Button>
                    </div>
                    <div className="flex items-center gap-2">
                      <select aria-label={`${row.name} 合併目標`} value={mergeTargets[row.id] ?? ""} onChange={(event) => setMergeTargets((previous) => ({ ...previous, [row.id]: event.target.value }))} className="w-36 admin-input"><option value="">合併至…</option>{activeOptions.filter((target) => target.id !== row.id).map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}</select>
                      <Button type="button" size="sm" variant="secondary" disabled={!mergeTargets[row.id] || saving} aria-label={`合併 ${row.name}`} onClick={() => { const target = activeOptions.find((item) => item.id === mergeTargets[row.id]); if (target) setPendingMerge({ source: row, target }); }}>合併</Button>
                    </div>
                    <RevisionHistory resource="tag" resourceId={row.id} name={savedRows.original(row.id)?.name ?? row.name} size="sm" unsaved={hasUnsaved} onReload={unsaved.reloadDiscardingChanges} />
                  </div>}
                </td>
              </tr>
            ))}
            {visibleRows.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-center text-base-300">
                  目前沒有標籤
                </td>
              </tr>
            )}
          </tbody>
      </AdminTable>

      {feedback ? <AdminFeedback {...feedback} /> : null}

      <ConfirmationDialog
        open={pendingDelete !== null}
        title="確認刪除標籤"
        description={pendingDelete ? (
          <>
            <span className="block">即將刪除標籤「{pendingDelete.name}」。</span>
            <TaxonomyUsage postCount={pendingDelete.postCount} />
            <span className="block">既有文章不會被刪除，之後可從垃圾桶復原標籤與文章關聯。</span>
          </>
        ) : ""}
        confirmLabel="確認刪除"
        pending={saving}
        onConfirm={() => pendingDelete && remove(pendingDelete.id)}
        onCancel={() => setPendingDelete(null)}
      />
      <ConfirmationDialog
        open={pendingSave !== null}
        title="確認儲存標籤"
        description={pendingSave ? (
          <>
            <SlugChangeNotice from={tagPath(savedSlug(pendingSave))} to={tagPath(pendingSave.slug.trim())} />
            <TaxonomyUsage postCount={pendingSave.postCount} />
          </>
        ) : ""}
        confirmLabel="確認儲存"
        pending={saving}
        onConfirm={() => pendingSave && update(pendingSave)}
        onCancel={() => setPendingSave(null)}
      />
      {unsaved.dialog}
      <ConfirmationDialog open={Boolean(pendingMerge)} title="確認合併標籤" description={pendingMerge ? `將「${pendingMerge.source.name}」的文章關聯移至「${pendingMerge.target.name}」，來源標籤會移入垃圾桶，之後可在垃圾桶撤銷合併。` : ""} confirmLabel="確認合併" pending={saving} onConfirm={merge} onCancel={() => setPendingMerge(null)} />
      <ConfirmationDialog open={Boolean(pendingUndo)} title="確認撤銷合併" description={pendingUndo ? `將復原「${pendingUndo.name}」，並把合併到「${pendingUndo.mergedInto}」的文章搬回。合併後調整過標籤的文章維持現狀。` : ""} confirmLabel="確認撤銷" pending={saving} onConfirm={undoMerge} onCancel={() => setPendingUndo(null)} />
    </div>
  );
}
