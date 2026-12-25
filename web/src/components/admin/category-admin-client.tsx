"use client";

import { slugError } from "@/lib/validations/slug.schema";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { parseApiResponse, isApiSuccess, getApiErrorMessage, requestErrorMessage } from "@/lib/api-client";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";
import { useSavedRows } from "@/components/admin/use-saved-rows";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { RevisionHistory } from "@/components/admin/revision-history";
import { AdminTable } from "@/components/admin/table";
import { SlugChangeNotice, TaxonomyUsage } from "@/components/admin/taxonomy-change";
import { publicCategoryPath } from "@/lib/utils/url";
import type { CategoryPurpose } from "@/modules/posts";

const purposeLabels = { PROFESSIONAL: "專業", LIFE: "生活", HIDDEN: "隱藏" };

/** 新增與編輯分類共用相同的用途選項。 */
function PurposeSelect({ label, value, onChange }: {
  label: string; value: CategoryPurpose; onChange: (purpose: CategoryPurpose) => void;
}) {
  return (
    <select aria-label={label} className="admin-input"
      value={value} onChange={event => onChange(event.target.value as CategoryPurpose)}>
      {Object.entries(purposeLabels).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select>
  );
}

type Usage = { affectedPosts: number; homepageReferences: string[] };

type Row = {
  purpose: CategoryPurpose;
  id: string;
  slug: string;
  name: string;
  showInNav: boolean;
  navOrder: number;
  postCount: number;
  deletedAt: string | null;
  /** 因合併而刪除且仍可撤銷時，為目標的名稱。 */
  mergedInto?: string;
};

export function CategoryAdminClient({ initialCategories }: { initialCategories: Row[] }) {
  const [rows, setRows] = useState<Row[]>(initialCategories);
  const [newSlug, setNewSlug] = useState("");
  const [newPurpose, setNewPurpose] = useState<CategoryPurpose>("PROFESSIONAL");
  const [draftPurposes, setDraftPurposes] = useState<Record<string, CategoryPurpose>>({});
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<({ row: Row } & Usage) | null>(null);
  const [pendingSave, setPendingSave] = useState<({ row: Row } & Usage) | null>(null);
  // 取用量時按鈕停用而失去焦點，關閉確認視窗後交還
  const [dialogTrigger, setDialogTrigger] = useState<HTMLElement | null>(null);
  const [deletedFeedback, setDeletedFeedback] = useState<{ row: Row; affectedPosts: number } | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"name-asc" | "usage-desc" | "nav-order">("nav-order");
  const [showTrash, setShowTrash] = useState(false);
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({});
  const [pendingUndo, setPendingUndo] = useState<Row | null>(null);
  const [pendingMerge, setPendingMerge] = useState<{ source: Row; target: Row } | null>(null);

  const savedRows = useSavedRows(initialCategories, (row) => JSON.stringify([row.name, row.slug, row.showInNav, row.navOrder]));
  const draftPurpose = (row: Row) => draftPurposes[row.id] ?? row.purpose;
  const isChanged = (row: Row) => savedRows.isChanged(row) || draftPurpose(row) !== row.purpose;
  const hasUnsaved = Boolean(newSlug || newName) || rows.some((row) => row.deletedAt == null && isChanged(row));
  const unsaved = useUnsavedChanges(hasUnsaved);

  /** 還原單一分類為上次儲存的內容。 */
  function discard(row: Row) {
    const original = savedRows.original(row.id);
    if (original) setRows((previous) => previous.map((item) => item.id === row.id
      ? { ...item, name: original.name, slug: original.slug, showInNav: original.showInNav, navOrder: original.navOrder } : item));
    setDraftPurposes((previous) => ({ ...previous, [row.id]: row.purpose }));
  }

  const activeOptions = useMemo(() => rows.filter((row) => row.deletedAt == null), [rows]);
  // 搜尋與排序依已儲存的內容，編輯中列不移動也不消失
  const saved = (row: Row) => savedRows.original(row.id) ?? row;
  const byName = (a: Row, b: Row) => saved(a).name.localeCompare(saved(b).name, "zh-Hant");
  const visibleRows = rows
    .filter((row) => showTrash ? row.deletedAt != null : row.deletedAt == null)
    .filter((row) => !query.trim() || `${saved(row).name} ${saved(row).slug}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .sort((a, b) => sort === "usage-desc"
      ? b.postCount - a.postCount || byName(a, b)
      : sort === "name-asc"
        ? byName(a, b)
        : saved(a).navOrder - saved(b).navOrder || byName(a, b));

  async function create() {
    setSaving(true);
    setFeedback(null);
    try {
      const error = slugError(newSlug);
      if (error) throw new Error(error);
      const res = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: newPurpose, slug: newSlug.trim(), name: newName.trim(), showInNav: false, navOrder: 0 }),
      });
      const json = await parseApiResponse<Row>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "新增失敗"));
      setRows((prev) => [{ ...json.data, postCount: 0, deletedAt: null }, ...prev]);
      savedRows.markSaved({ ...json.data, postCount: 0, deletedAt: null });
      setNewPurpose("PROFESSIONAL");
      setNewSlug("");
      setNewName("");
      setFeedback({ tone: "success", message: "已新增" });
    } catch (error: unknown) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "新增失敗") });
    } finally {
      setSaving(false);
    }
  }

  async function readUsage(row: Row): Promise<Usage> {
    const res = await fetch(`/api/categories/${row.id}`, { method: "GET" });
    const json = await parseApiResponse<Usage>(res);
    if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "無法取得使用量"));
    return json.data;
  }

  /** 查詢使用量後開啟確認視窗。 */
  async function confirmWithUsage(row: Row, open: (pending: { row: Row } & Usage) => void) {
    setSaving(true);
    setFeedback(null);
    try {
      open({ row, ...(await readUsage(row)) });
    } catch (error: unknown) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "無法取得使用量") });
    } finally {
      setSaving(false);
    }
  }

  const savedSlug = (row: Row) => (savedRows.original(row.id)?.slug ?? row.slug).trim();

  /** 改代稱或改為隱藏會影響公開網址，先說明影響再儲存。 */
  async function requestSave(row: Row) {
    const slugChanged = savedSlug(row) !== row.slug.trim();
    const hiding = draftPurpose(row) === "HIDDEN" && row.purpose !== "HIDDEN";
    const invalid = slugError(row.slug) || !row.name.trim();
    if (!invalid && (slugChanged || hiding)) await confirmWithUsage(row, setPendingSave);
    else await update(row);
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
      const res = await fetch(`/api/categories/${row.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: draftPurpose(row), slug: row.slug.trim(), name: row.name, showInNav: row.showInNav, navOrder: row.navOrder }),
      });
      const json = await parseApiResponse<Row>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "更新失敗"));
      setRows(previous => previous.map(item => item.id === row.id
        ? { ...item, purpose: draftPurpose(row) } : item));
      savedRows.markSaved(row);
      setFeedback({ tone: "success", message: `已更新「${row.name}」` });
    } catch (error: unknown) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "更新失敗") });
    } finally {
      setPendingSave(null);
      setSaving(false);
    }
  }

  async function remove() {
    if (!pendingDelete) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/categories/${pendingDelete.row.id}`, { method: "DELETE" });
      const json = await parseApiResponse<Row & { affectedPosts: number }>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "刪除失敗"));
      setRows((prev) => prev.map((r) => (r.id === pendingDelete.row.id ? { ...r, deletedAt: new Date().toISOString() } : r)));
      setDeletedFeedback({ row: pendingDelete.row, affectedPosts: json.data.affectedPosts });
    } catch (error: unknown) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "刪除失敗") });
    } finally {
      setPendingDelete(null);
      setSaving(false);
    }
  }

  async function restore(row = deletedFeedback?.row) {
    if (!row) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/categories/${row.id}`, { method: "PATCH" });
      const json = await parseApiResponse<{ id: string }>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "復原失敗"));
      setRows((prev) => prev.map((item) => (item.id === row.id ? { ...item, deletedAt: null, mergedInto: undefined } : item)));
      setDeletedFeedback(null);
      setFeedback({ tone: "success", message: "已復原分類" });
    } catch (error: unknown) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "復原失敗") });
    } finally {
      setSaving(false);
    }
  }

  async function merge() {
    if (!pendingMerge) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/categories/${pendingMerge.source.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mergeIntoId: pendingMerge.target.id }),
      });
      const json = await parseApiResponse<{ id: string; movedPosts: number }>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "合併失敗"));
      setRows((previous) => previous.map((row) => row.id === pendingMerge.source.id
        ? { ...row, deletedAt: new Date().toISOString(), showInNav: false, mergedInto: pendingMerge.target.name }
        : row.id === pendingMerge.target.id ? { ...row, postCount: row.postCount + json.data.movedPosts } : row));
      markNavSaved(pendingMerge.source.id, false);
      setFeedback({ tone: "success", message: `已合併 ${json.data.movedPosts} 篇文章關聯` });
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "合併失敗") });
    } finally {
      setPendingMerge(null);
      setSaving(false);
    }
  }

  /** 合併與撤銷會改變伺服器上的導覽顯示，同步更新「上次儲存的內容」。 */
  function markNavSaved(id: string, showInNav: boolean) {
    const original = savedRows.original(id);
    if (original) savedRows.markSaved({ ...original, showInNav });
  }

  /** 撤銷後以伺服器回傳的導覽設定更新該列，避免之後儲存時寫回舊值。 */
  async function undoMerge() {
    if (!pendingUndo) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/categories/${pendingUndo.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ undoMerge: true }) });
      const json = await parseApiResponse<{ movedPosts: number; skippedPosts: number; showInNav?: boolean }>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "撤銷合併失敗"));
      const { movedPosts, skippedPosts, showInNav = false } = json.data;
      markNavSaved(pendingUndo.id, showInNav);
      setRows((previous) => previous.map((row) => row.id === pendingUndo.id ? { ...row, deletedAt: null, mergedInto: undefined, showInNav } : row));
      setFeedback({
        tone: "success",
        message: `已撤銷合併，搬回 ${movedPosts} 篇文章${skippedPosts ? `；${skippedPosts} 篇在合併後調整過，維持目前分類` : ""}。使用量會在重新整理後更新。`,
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
      <section className="grid gap-3 lg:grid-cols-[1fr_1fr_auto_auto]">
        <label className="grid gap-1 text-sm font-semibold text-primary">
          新分類 Slug
          <input className="admin-input" placeholder="slug（例如：策略）" value={newSlug} onChange={(e) => setNewSlug(e.target.value)} />
        </label>
        <label className="grid gap-1 text-sm font-semibold text-primary">
          新分類名稱
          <input className="admin-input" placeholder="名稱（例如：策略）" value={newName} onChange={(e) => setNewName(e.target.value)} />
        </label>
        <label className="grid gap-1 text-sm font-semibold text-primary">
          首頁用途
          <PurposeSelect label="新分類首頁用途" value={newPurpose} onChange={setNewPurpose} />
        </label>
        <Button className="self-end" type="button" onClick={create} disabled={saving || !newSlug.trim() || !newName.trim()}>
          新增
        </Button>
      </section>
      <p className="text-sm text-base-300">生活分類的文章列在「/life」與編輯風首頁的「生活靈感」，不列在文章總覽。隱藏分類不對訪客顯示，其中的文章仍可閱讀。</p>

      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm font-semibold">搜尋分類<input type="search" aria-label="搜尋分類" value={query} onChange={(event) => setQuery(event.target.value)} className="h-10 admin-input" /></label>
        <label className="grid gap-1 text-sm font-semibold">分類排序<select aria-label="分類排序" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="h-10 admin-input"><option value="nav-order">導覽排序</option><option value="name-asc">名稱</option><option value="usage-desc">文章數</option></select></label>
        <Button className="h-10 !py-2" type="button" variant="secondary" onClick={() => setShowTrash((value) => !value)}>{showTrash ? "返回分類" : "垃圾桶"}</Button>
      </div>

      <AdminTable stickyActions className="[--actions-width:15rem]" ariaLabel="分類管理資料表">
          <thead className="bg-base-100 text-left text-base-300">
            <tr>
              <th className="w-px whitespace-nowrap px-2 py-3">顯示</th>
              <th className="min-w-[16rem] px-2 py-3">名稱／Slug</th>
              <th className="w-px whitespace-nowrap px-2 py-3">排序</th>
              <th className="w-px whitespace-nowrap px-2 py-3">首頁用途</th>
              <th className="w-px whitespace-nowrap px-2 py-3">使用量</th>
              <th className="w-[var(--actions-width)] px-2 py-3">動作</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => (
              <tr key={row.id} className="border-t border-line">
                <td className="px-2 py-3">
                  <input
                    type="checkbox"
                    aria-label={`${row.name} 顯示於導覽`}
                    className="h-4 w-4 accent-primary"
                    checked={row.showInNav}
                    onChange={(e) =>
                      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, showInNav: e.target.checked } : r)))
                    }
                  />
                </td>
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
                <td className="px-2 py-3">
                  <input
                    type="number"
                    aria-label={`${row.name} 導覽排序`}
                    className="w-20 admin-input"
                    value={row.navOrder}
                    onChange={(e) =>
                      setRows((prev) =>
                        prev.map((r) => {
                          if (r.id !== row.id) return r;
                          const value = Number(e.target.value);
                          return { ...r, navOrder: Number.isFinite(value) ? value : 0 };
                        })
                      )
                    }
                  />
                </td>
                <td className="px-2 py-3">
                  {showTrash ? purposeLabels[row.purpose] : (
                    <PurposeSelect label={`${row.name} 首頁用途`} value={draftPurpose(row)}
                      onChange={purpose => setDraftPurposes(previous => ({ ...previous, [row.id]: purpose }))} />
                  )}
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
                      <Button type="button" size="sm" variant="secondary" disabled={saving} onClick={(event) => { setDialogTrigger(event.currentTarget); requestSave(row); }}>
                        儲存
                      </Button>
                      {isChanged(row) ? <Button type="button" size="sm" variant="ghost" disabled={saving} aria-label={`取消編輯 ${savedRows.original(row.id)?.name}`} onClick={() => unsaved.requestDiscard(() => discard(row))}>取消</Button> : null}
                      <Button type="button" size="sm" variant="danger" disabled={saving} onClick={(event) => { setDialogTrigger(event.currentTarget); confirmWithUsage(row, setPendingDelete); }}>
                        刪除
                      </Button>
                    </div>
                    <div className="flex items-center gap-2">
                      <select aria-label={`${row.name} 合併目標`} value={mergeTargets[row.id] ?? ""} onChange={(event) => setMergeTargets((previous) => ({ ...previous, [row.id]: event.target.value }))} className="w-36 admin-input"><option value="">合併至…</option>{activeOptions.filter((target) => target.id !== row.id).map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}</select>
                      <Button type="button" size="sm" variant="secondary" disabled={!mergeTargets[row.id] || saving} aria-label={`合併 ${row.name}`} onClick={() => { const target = activeOptions.find((item) => item.id === mergeTargets[row.id]); if (target) setPendingMerge({ source: row, target }); }}>合併</Button>
                    </div>
                    <RevisionHistory resource="category" resourceId={row.id} name={savedRows.original(row.id)?.name ?? row.name} size="sm" unsaved={hasUnsaved} onReload={unsaved.reloadDiscardingChanges} />
                  </div>}
                </td>
              </tr>
            ))}
            {visibleRows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-base-300">
                  目前沒有分類
                </td>
              </tr>
            )}
          </tbody>
      </AdminTable>

      {feedback ? <AdminFeedback {...feedback} /> : null}
      {deletedFeedback ? (
        <AdminFeedback
          tone="success"
          message={`已刪除「${deletedFeedback.row.name}」，${deletedFeedback.affectedPosts} 篇文章仍會保留。`}
          onRetry={() => restore()}
          retryLabel="復原"
          retryDisabled={saving}
        />
      ) : null}
      <ConfirmationDialog
        open={Boolean(pendingDelete)}
        title="確認刪除分類"
        returnFocus={dialogTrigger}
        description={
          pendingDelete ? (
            <>
              <span className="block">即將刪除分類「{pendingDelete.row.name}」。</span>
              <TaxonomyUsage postCount={pendingDelete.affectedPosts} homepage={pendingDelete.homepageReferences} />
              <span className="block">刪除分類不會刪除文章，之後可從垃圾桶復原。</span>
            </>
          ) : ""
        }
        confirmLabel="確認刪除"
        pending={saving}
        onConfirm={remove}
        onCancel={() => setPendingDelete(null)}
      />
      <ConfirmationDialog
        open={Boolean(pendingSave)}
        title="確認儲存分類"
        returnFocus={dialogTrigger}
        description={pendingSave ? (
          <>
            {savedSlug(pendingSave.row) !== pendingSave.row.slug.trim() ? (
              <SlugChangeNotice
                from={publicCategoryPath({ slug: savedSlug(pendingSave.row), purpose: pendingSave.row.purpose })}
                to={publicCategoryPath({ slug: pendingSave.row.slug.trim(), purpose: draftPurpose(pendingSave.row) })}
                redirects={draftPurpose(pendingSave.row) !== "HIDDEN"}
              />
            ) : null}
            <TaxonomyUsage postCount={pendingSave.affectedPosts} homepage={pendingSave.homepageReferences} />
            {draftPurpose(pendingSave.row) === "HIDDEN" ? (
              <span className="block">隱藏分類不對訪客顯示，分類網址與舊網址回應 404；其中的文章仍可閱讀。</span>
            ) : null}
          </>
        ) : ""}
        confirmLabel="確認儲存"
        pending={saving}
        onConfirm={() => pendingSave && update(pendingSave.row)}
        onCancel={() => setPendingSave(null)}
      />
      {unsaved.dialog}
      <ConfirmationDialog open={Boolean(pendingMerge)} title="確認合併分類" description={pendingMerge ? `將「${pendingMerge.source.name}」的文章關聯移至「${pendingMerge.target.name}」，來源分類會移入垃圾桶，之後可在垃圾桶撤銷合併。${pendingMerge.source.purpose !== pendingMerge.target.purpose
        ? `合併後文章會改為目標分類的用途（${purposeLabels[pendingMerge.target.purpose]}）。` : ""}` : ""} confirmLabel="確認合併" pending={saving} onConfirm={merge} onCancel={() => setPendingMerge(null)} />
      <ConfirmationDialog open={Boolean(pendingUndo)} title="確認撤銷合併" description={pendingUndo ? `將復原「${pendingUndo.name}」，並把合併到「${pendingUndo.mergedInto}」的文章搬回。合併後調整過分類的文章維持現狀。` : ""} confirmLabel="確認撤銷" pending={saving} onConfirm={undoMerge} onCancel={() => setPendingUndo(null)} />
    </div>
  );
}
