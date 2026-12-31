"use client";

import { useState, type ReactNode } from "react";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { RevisionHistory } from "@/components/admin/revision-history";
import { AdminTable, AdminTableEmpty } from "@/components/admin/table";
import { SlugChangeNotice, TaxonomyUsage } from "@/components/admin/taxonomy-change";
import { useSavedRows } from "@/components/admin/use-saved-rows";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";
import { slugError } from "@/lib/validations/slug.schema";

type Fields = { name: string; slug: string };
export type TaxonomyRow<Draft extends Fields = Fields> = Draft & {
  id: string;
  postCount: number;
  deletedAt: string | null;
  /** 因合併而刪除且仍可撤銷時，為目標的名稱。 */
  mergedInto?: string;
};

type Column<Draft> = "name" | {
  header: string;
  render: (draft: Draft, change: (patch: Partial<Draft>) => void, saved: Draft, showTrash: boolean) => ReactNode;
};

export type TaxonomyConfig<Draft extends Fields = Fields> = {
  resource: "category" | "tag";
  label: string;
  apiPath: string;
  examples: Fields;
  empty: Draft;
  /** 只取可編輯欄位，供寫入、判斷變更與取消編輯共用。 */
  values: (row: TaxonomyRow<Draft>) => Draft;
  publicPath: (draft: Draft) => string;
  deleteNotice: string;
  columns?: Column<Draft>[];
  createField?: (draft: Draft, change: (patch: Partial<Draft>) => void) => ReactNode;
  help?: string;
  navOrder?: (draft: Draft) => number;
  checkUsage?: boolean;
  hidden?: { matches: (draft: Draft) => boolean; notice: string };
  deletedMessage?: (name: string, affectedPosts: number) => string;
  mergeWarning?: (source: Draft, target: Draft) => string;
  mergeFields?: (undo?: UndoResult) => Partial<Draft>;
};

type Usage = { affectedPosts: number; homepageReferences?: string[] };
type UndoResult = { movedPosts: number; skippedPosts: number; showInNav?: boolean };
type Feedback = { tone: "success" | "error"; message: string };
type Confirmation = {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  returnFocus?: HTMLElement;
  onConfirm: () => Promise<void>;
};
type RequestOptions = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  id?: string;
  body?: unknown;
  fallback: string;
};

export function TaxonomyAdminClient<Draft extends Fields>({ initialRows, config }: {
  initialRows: TaxonomyRow<Draft>[];
  config: TaxonomyConfig<Draft>;
}) {
  type Row = TaxonomyRow<Draft>;
  const { label, values, navOrder, columns = ["name"] } = config;
  const [rows, setRows] = useState(initialRows);
  const [draft, setDraft] = useState(config.empty);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [deletedFeedback, setDeletedFeedback] = useState<{ row: Row; message: string } | null>(null);
  const [pending, setPending] = useState<Confirmation | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState(navOrder ? "nav-order" : "name-asc");
  const [showTrash, setShowTrash] = useState(false);
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({});

  const savedRows = useSavedRows(initialRows, (row) => JSON.stringify(values(row)));
  const saved = (row: Row) => savedRows.original(row.id) ?? row;
  const active = rows.filter((row) => row.deletedAt == null);
  const hasUnsaved = Boolean(draft.slug || draft.name) || active.some(savedRows.isChanged);
  const unsaved = useUnsavedChanges(hasUnsaved);

  // 搜尋與排序依已儲存的內容，編輯中的列不移動也不消失。
  const search = query.trim().toLocaleLowerCase();
  const visibleRows = (showTrash ? rows.filter((row) => row.deletedAt != null) : active)
    .filter((row) => !search || `${saved(row).name} ${saved(row).slug}`.toLocaleLowerCase().includes(search))
    .sort((a, b) => {
      if (sort === "usage-desc" && a.postCount !== b.postCount) return b.postCount - a.postCount;
      const left = saved(a);
      const right = saved(b);
      const order = sort === "nav-order" && navOrder ? navOrder(left) - navOrder(right) : 0;
      return order || left.name.localeCompare(right.name, "zh-Hant");
    });

  function patchRow(id: string, change: Partial<TaxonomyRow> | Partial<Draft>) {
    setRows((previous) => previous.map((row) => row.id === id ? { ...row, ...change } : row));
  }

  async function request<T>({ method, id, body, fallback }: RequestOptions, apply: (data: T) => void) {
    setSaving(true);
    if (method !== "PATCH") setFeedback(null);
    try {
      const response = await fetch(id === undefined ? config.apiPath : `${config.apiPath}/${id}`, {
        method,
        ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      const json = await parseApiResponse<T>(response);
      if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, fallback));
      apply(json.data);
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, fallback) });
    } finally {
      setSaving(false);
    }
  }

  function create() {
    const message = slugError(draft.slug);
    if (message) return setFeedback({ tone: "error", message });
    const body = { ...draft, slug: draft.slug.trim(), name: draft.name.trim() };
    return request<Row>({ method: "POST", body, fallback: "新增失敗" }, (data) => {
      const created = { ...data, postCount: 0, deletedAt: null };
      setRows((previous) => [created, ...previous]);
      savedRows.markSaved(created);
      setDraft(config.empty);
      setFeedback({ tone: "success", message: "已新增" });
    });
  }

  function update(row: Row) {
    const body = { ...values(row), slug: row.slug.trim() };
    return request({ method: "PUT", id: row.id, body, fallback: "更新失敗" }, () => {
      savedRows.markSaved(row);
      setFeedback({ tone: "success", message: `已更新「${row.name}」` });
    });
  }

  function remove(row: Row) {
    return request<Usage>({ method: "DELETE", id: row.id, fallback: "刪除失敗" }, (data) => {
      patchRow(row.id, { deletedAt: new Date().toISOString() });
      if (config.deletedMessage) {
        setDeletedFeedback({ row, message: config.deletedMessage(row.name, data.affectedPosts) });
      } else {
        setFeedback({ tone: "success", message: "已刪除" });
      }
    });
  }

  function restore(row: Row) {
    return request({ method: "PATCH", id: row.id, fallback: "復原失敗" }, () => {
      patchRow(row.id, { deletedAt: null, mergedInto: undefined });
      setDeletedFeedback(null);
      setFeedback({ tone: "success", message: `已復原${label}` });
    });
  }

  /** 合併與撤銷只同步伺服器改動的欄位，保留其他欄位尚未儲存的輸入。 */
  function syncMergeFields(row: Row, undo?: UndoResult) {
    const change = config.mergeFields?.(undo);
    if (change) savedRows.markSaved({ ...saved(row), ...change });
    return change;
  }

  function merge(source: Row, target: Row) {
    const body = { mergeIntoId: target.id };
    return request<{ movedPosts: number }>({ method: "PATCH", id: source.id, body, fallback: "合併失敗" }, ({ movedPosts }) => {
      const change = syncMergeFields(source);
      const deletedAt = new Date().toISOString();
      setRows((previous) => previous.map((row) => {
        if (row.id === source.id) return { ...row, ...change, deletedAt, mergedInto: target.name };
        if (row.id === target.id) return { ...row, postCount: row.postCount + movedPosts };
        return row;
      }));
      setFeedback({ tone: "success", message: `已合併 ${movedPosts} 篇文章關聯` });
    });
  }

  function undoMerge(row: Row) {
    return request<UndoResult>({ method: "PATCH", id: row.id, body: { undoMerge: true }, fallback: "撤銷合併失敗" }, (data) => {
      const { movedPosts, skippedPosts } = data;
      const change = syncMergeFields(row, data);
      patchRow(row.id, { ...change, deletedAt: null, mergedInto: undefined });
      setFeedback({
        tone: "success",
        message: `已撤銷合併，搬回 ${movedPosts} 篇文章${skippedPosts ? `；${skippedPosts} 篇在合併後調整過，維持目前${label}` : ""}。使用量會在重新整理後更新。`,
      });
    });
  }

  function confirmWithUsage(row: Row, trigger: HTMLElement, dialog: (usage: ReactNode) => Confirmation) {
    if (!config.checkUsage) {
      setPending(dialog(<TaxonomyUsage postCount={row.postCount} />));
      return;
    }
    // 查詢期間按鈕停用而失去焦點，關閉確認視窗時交還。
    return request<Usage>({ method: "GET", id: row.id, fallback: "無法取得使用量" }, (usage) => {
      setPending({
        ...dialog(<TaxonomyUsage postCount={usage.affectedPosts} homepage={usage.homepageReferences} />),
        returnFocus: trigger,
      });
    });
  }

  function requestSave(row: Row, trigger: HTMLElement) {
    const message = slugError(row.slug) ?? (row.name.trim() ? null : "請填寫 slug 與名稱");
    if (message) return setFeedback({ tone: "error", message });

    const original = saved(row);
    const slugChanged = original.slug.trim() !== row.slug.trim();
    const hidden = config.hidden?.matches(row);
    const hiding = hidden && !config.hidden?.matches(original);
    if (!slugChanged && !hiding) return update(row);

    return confirmWithUsage(row, trigger, (usage) => ({
      title: `確認儲存${label}`,
      description: (
        <>
          {slugChanged ? (
            <SlugChangeNotice
              from={config.publicPath({ ...original, slug: original.slug.trim() })}
              to={config.publicPath({ ...row, slug: row.slug.trim() })}
              redirects={!hidden}
            />
          ) : null}
          {usage}
          {hidden ? <span className="block">{config.hidden?.notice}</span> : null}
        </>
      ),
      confirmLabel: "確認儲存",
      onConfirm: () => update(row),
    }));
  }

  function requestDelete(row: Row, trigger: HTMLElement) {
    return confirmWithUsage(row, trigger, (usage) => ({
      title: `確認刪除${label}`,
      description: (
        <>
          <span className="block">即將刪除{label}「{row.name}」。</span>
          {usage}
          <span className="block">{config.deleteNotice}</span>
        </>
      ),
      confirmLabel: "確認刪除",
      onConfirm: () => remove(row),
    }));
  }

  function requestMerge(source: Row) {
    const target = active.find((row) => row.id === mergeTargets[source.id]);
    if (!target) return;
    const warning = config.mergeWarning?.(saved(source), saved(target)) ?? "";
    setPending({
      title: `確認合併${label}`,
      description: `將「${source.name}」的文章關聯移至「${target.name}」，來源${label}會移入垃圾桶，之後可在垃圾桶撤銷合併。${warning}`,
      confirmLabel: "確認合併",
      onConfirm: () => merge(source, target),
    });
  }

  function requestUndo(row: Row) {
    setPending({
      title: "確認撤銷合併",
      description: `將復原「${row.name}」，並把合併到「${row.mergedInto}」的文章搬回。合併後調整過${label}的文章維持現狀。`,
      confirmLabel: "確認撤銷",
      onConfirm: () => undoMerge(row),
    });
  }

  function actions(row: Row) {
    if (showTrash) {
      const merged = row.mergedInto !== undefined;
      return (
        <div className="grid w-52 justify-items-start gap-2 md:max-lg:w-30">
          {merged ? <>
            <p className="text-xs text-base-300">已合併至「{row.mergedInto}」</p>
            <Button variant="secondary" type="button" size="sm" disabled={saving} onClick={() => requestUndo(row)} aria-label={`撤銷合併 ${row.name}`}>撤銷合併</Button>
          </> : null}
          <Button variant="secondary" type="button" size="sm" disabled={saving} onClick={() => restore(row)} aria-label={`復原 ${row.name}`}>
            {merged ? "只復原項目" : "復原"}
          </Button>
        </div>
      );
    }

    const original = saved(row);
    return (
      <div className="grid w-52 gap-2 md:max-lg:w-30">
        <div className="flex gap-2 md:max-lg:flex-wrap">
          <Button type="button" size="sm" variant="secondary" disabled={saving} onClick={(event) => requestSave(row, event.currentTarget)}>儲存</Button>
          {savedRows.isChanged(row) ? (
            <Button type="button" size="sm" variant="ghost" disabled={saving} aria-label={`取消編輯 ${original.name}`}
              onClick={() => unsaved.requestDiscard(() => patchRow(row.id, values(original)))}>取消</Button>
          ) : null}
          <Button type="button" size="sm" variant="danger" disabled={saving} onClick={(event) => requestDelete(row, event.currentTarget)}>刪除</Button>
        </div>
        <div className="flex items-center gap-2 md:max-lg:flex-wrap">
          <select aria-label={`${row.name} 合併目標`} value={mergeTargets[row.id] ?? ""} className="w-36 admin-input md:max-lg:w-full"
            onChange={(event) => setMergeTargets({ ...mergeTargets, [row.id]: event.target.value })}>
            <option value="">合併至…</option>
            {active.filter((target) => target.id !== row.id).map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
          </select>
          <Button type="button" size="sm" variant="secondary" disabled={!mergeTargets[row.id] || saving}
            aria-label={`合併 ${row.name}`} onClick={() => requestMerge(row)}>合併</Button>
        </div>
        <RevisionHistory resource={config.resource} resourceId={row.id} name={original.name} size="sm"
          unsaved={hasUnsaved} onReload={unsaved.reloadDiscardingChanges} />
      </div>
    );
  }

  return (
    <div className="space-y-6 admin-card p-6">
      <section className={config.createField ? "grid gap-3 lg:grid-cols-[1fr_1fr_auto_auto]" : "grid gap-3 lg:grid-cols-[1fr_1fr_auto]"}>
        <label className="grid gap-1 text-sm font-semibold text-primary">
          新{label} Slug
          <input className="admin-input" placeholder={`slug（例如：${config.examples.slug}）`} value={draft.slug}
            onChange={(event) => setDraft({ ...draft, slug: event.target.value })} />
        </label>
        <label className="grid gap-1 text-sm font-semibold text-primary">
          新{label}名稱
          <input className="admin-input" placeholder={`名稱（例如：${config.examples.name}）`} value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </label>
        {config.createField?.(draft, (patch) => setDraft({ ...draft, ...patch }))}
        <Button className="self-end" type="button" onClick={create} disabled={saving || !draft.slug.trim() || !draft.name.trim()}>新增</Button>
      </section>
      {config.help ? <p className="text-sm text-base-300">{config.help}</p> : null}

      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm font-semibold">
          搜尋{label}
          <input type="search" aria-label={`搜尋${label}`} value={query} onChange={(event) => setQuery(event.target.value)} className="h-10 admin-input" />
        </label>
        <label className="grid gap-1 text-sm font-semibold">
          {label}排序
          <select aria-label={`${label}排序`} value={sort} onChange={(event) => setSort(event.target.value)} className="h-10 admin-input">
            {navOrder ? <option value="nav-order">導覽排序</option> : null}
            <option value="name-asc">名稱</option>
            <option value="usage-desc">文章數</option>
          </select>
        </label>
        <Button className="h-10 py-2!" type="button" variant="secondary" onClick={() => setShowTrash((value) => !value)}>
          {showTrash ? `返回${label}` : "垃圾桶"}
        </Button>
      </div>

      {/* md 到 lg 之間動作改為直排，固定欄才不會蓋住左側的輸入框 */}
      <AdminTable stickyActions className="scroll-hint [--actions-width:15rem] md:max-lg:[--actions-width:8.5rem]" ariaLabel={`${label}管理資料表`}>
        <thead className="bg-base-100 text-left text-base-300">
          <tr>
            {columns.map((column) => column === "name"
              ? <th key="name" className="min-w-[16rem] px-2 py-3 md:max-lg:min-w-41.5">名稱／Slug</th>
              : <th key={column.header} className="w-px whitespace-nowrap px-2 py-3">{column.header}</th>)}
            <th className="w-px whitespace-nowrap px-2 py-3">使用量</th>
            <th className="w-[var(--actions-width)] px-2 py-3">動作</th>
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row) => (
            <tr key={row.id} className="border-t border-line">
              {columns.map((column) => column === "name" ? (
                <NameCell key="name" row={row} change={(patch) => patchRow(row.id, patch)} />
              ) : (
                <td key={column.header} className="px-2 py-3">
                  {column.render(row, (patch) => patchRow(row.id, patch), saved(row), showTrash)}
                </td>
              ))}
              <td className="w-px whitespace-nowrap px-2 py-3">{row.postCount} 篇文章</td>
              <td className="px-2 py-3">{actions(row)}</td>
            </tr>
          ))}
          {visibleRows.length === 0 && <AdminTableEmpty colSpan={columns.length + 2} message={`目前沒有${label}`} />}
        </tbody>
      </AdminTable>

      {feedback ? <AdminFeedback {...feedback} /> : null}
      {deletedFeedback ? (
        <AdminFeedback tone="success" message={deletedFeedback.message} onRetry={() => restore(deletedFeedback.row)}
          retryLabel="復原" retryDisabled={saving} />
      ) : null}
      {pending ? (
        <ConfirmationDialog
          open title={pending.title} description={pending.description} confirmLabel={pending.confirmLabel}
          returnFocus={pending.returnFocus} pending={saving} onCancel={() => setPending(null)}
          onConfirm={async () => {
            await pending.onConfirm();
            setPending(null);
          }}
        />
      ) : null}
      {unsaved.dialog}
    </div>
  );
}

function NameCell({ row, change }: { row: Fields; change: (patch: Partial<Fields>) => void }) {
  const error = slugError(row.slug);
  return (
    // 寬度設在儲存格：admin.css 讓 label.grid 內的輸入框一律填滿，寫在 input 上的寬度不會生效
    <td className="min-w-[16rem] space-y-2 px-2 py-3 md:max-lg:min-w-41.5">
      <label className="grid gap-1 text-xs text-base-300">
        名稱
        <input className="admin-input" aria-label={`${row.name} 名稱`} value={row.name}
          onChange={(event) => change({ name: event.target.value })} />
      </label>
      <label className="grid gap-1 text-xs text-base-300">
        Slug
        <input className="admin-input" aria-label={`${row.name} Slug`} value={row.slug}
          onChange={(event) => change({ slug: event.target.value })} />
      </label>
      {error ? <span role="alert" className="text-sm text-danger">{error}</span> : null}
      {!row.name.trim() ? <span role="alert" className="block text-sm text-danger">請填寫名稱</span> : null}
    </td>
  );
}
