"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { useSavedRows } from "@/components/admin/use-saved-rows";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";

/** 文字欄位或固定選項；第一個欄位是清單上顯示的名稱，新增時選第一個選項。 */
export type ManagedField = { key: string; label: string } & (
  | { maxLength: number; multiline?: boolean; options?: undefined }
  | { options: Array<{ value: string; label: string }> }
);
export type ManagedValues = { enabled: boolean; [key: string]: string | boolean };
export type ManagedItem = { id: string; enabled: boolean; deletedAt: string | null; [key: string]: string | number | boolean | null };

type Props = {
  /** 資源名稱，用於標題與訊息。 */
  resourceName: string;
  /** `POST`、`PUT {ids}` 排序；`/:id` 支援 `PUT`、`DELETE`、`PATCH {restore:true}`。 */
  apiPath: string;
  fields: ManagedField[];
  items: ManagedItem[];
  /** 回傳各欄位的錯誤訊息；沒有錯誤時為空物件。 */
  validate: (values: ManagedValues) => Record<string, string | undefined>;
  /** 可依項目說明影響範圍。 */
  deleteDescription: string | ((item: ManagedItem) => string);
  /** 每個項目的額外操作；`reload` 會放棄未儲存內容後重新載入。 */
  itemActions?: (item: ManagedItem, context: { unsaved: boolean; reload: () => void }) => ReactNode;
};

type Errors = Record<string, string | undefined>;
type Feedback = { tone: "success" | "error"; message: string };

/** 可啟停、排序、軟刪除與還原的清單管理介面。 */
export function ManagedListClient({ resourceName, apiPath, fields, items, validate, deleteDescription, itemActions }: Props) {
  const hydrated = useHydrated();
  const nameKey = fields[0].key;
  const blank = (): ManagedValues => ({ ...Object.fromEntries(fields.map((field) => [field.key, field.options?.[0].value ?? ""])), enabled: true });
  const values = (item: ManagedItem): ManagedValues =>
    ({ ...Object.fromEntries(fields.map((field) => [field.key, String(item[field.key] ?? "")])), enabled: item.enabled });
  const fingerprint = (item: ManagedItem) => JSON.stringify(values(item));

  const [rows, setRows] = useState(items);
  const [draft, setDraft] = useState<ManagedValues>(blank);
  const [errors, setErrors] = useState<Record<string, Errors>>({});
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ManagedItem | null>(null);
  const saved = useSavedRows(items, fingerprint);
  const active = rows.filter((row) => !row.deletedAt);
  const dirty = JSON.stringify(draft) !== JSON.stringify(blank()) || active.some((row) => saved.isChanged(row));
  const unsaved = useUnsavedChanges(dirty);
  const movedButton = useRef<HTMLElement | null>(null);

  // 排序中按鈕停用而失去焦點，完成後交還一次；留著會讓之後的操作也跳回這裡
  useEffect(() => {
    if (busy || !movedButton.current) return;
    if (document.activeElement === document.body) movedButton.current.focus();
    movedButton.current = null;
  }, [busy]);

  const nameOf = (item: ManagedItem) => String((saved.original(item.id) ?? item)[nameKey]);
  const patchRow = (id: string, change: Partial<ManagedItem>) =>
    setRows((previous) => previous.map((row) => row.id === id ? { ...row, ...change } as ManagedItem : row));

  /** 呼叫 API 並回報結果；失敗時回傳 undefined，畫面保留輸入。 */
  async function call<T>(path: string, method: string, body: unknown, success: string): Promise<T | undefined> {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(path, {
        method,
        ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      const json = await parseApiResponse<T>(response);
      if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "操作失敗"));
      setFeedback({ tone: "success", message: success });
      return json.data;
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "操作失敗") });
    } finally {
      setBusy(false);
    }
  }

  function invalid(key: string, input: ManagedValues) {
    const found = validate(input);
    setErrors((previous) => ({ ...previous, [key]: found }));
    return Object.values(found).some(Boolean);
  }

  async function create() {
    if (invalid("new", draft)) return;
    const created = await call<ManagedItem>(apiPath, "POST", draft, `已新增${resourceName}`);
    if (!created) return;
    setRows((previous) => [...previous, created]);
    saved.markSaved(created);
    setDraft(blank());
  }

  async function save(row: ManagedItem) {
    if (invalid(row.id, values(row))) return;
    const updated = await call<ManagedItem>(`${apiPath}/${row.id}`, "PUT", values(row), "已儲存");
    if (!updated) return;
    patchRow(row.id, updated);
    saved.markSaved({ ...row, ...updated });
  }

  async function move(id: string, offset: number, button: HTMLElement) {
    const ids = active.map((row) => row.id);
    const from = ids.indexOf(id);
    const to = from + offset;
    if (busy || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    movedButton.current = button;
    if (!(await call(apiPath, "PUT", { ids }, "已更新順序"))) return;
    setRows((previous) => [...ids.map((key) => previous.find((row) => row.id === key)!), ...previous.filter((row) => !ids.includes(row.id))]);
  }

  async function remove(row: ManagedItem) {
    const done = await call(`${apiPath}/${row.id}`, "DELETE", undefined, `已刪除，可在「已刪除」還原`);
    setPendingDelete(null);
    if (done) patchRow(row.id, { deletedAt: new Date().toISOString() });
  }

  async function restore(row: ManagedItem) {
    if (await call(`${apiPath}/${row.id}`, "PATCH", { restore: true }, "已還原")) patchRow(row.id, { deletedAt: null });
  }

  return (
    <fieldset disabled={!hydrated} className="min-w-0 space-y-6">
      {feedback ? <AdminFeedback {...feedback} /> : null}
      <div className="flex justify-end">
        <Button type="button" variant="secondary" size="sm" onClick={() => setShowDeleted((value) => !value)}>
          {showDeleted ? "返回清單" : "已刪除"}
        </Button>
      </div>

      {showDeleted ? (
        <ul className="space-y-3">
          {rows.filter((row) => row.deletedAt).map((row) => (
            <li key={row.id} className="admin-card flex flex-wrap items-center justify-between gap-3 p-4">
              <span className="font-semibold text-primary">{nameOf(row)}</span>
              <Button type="button" variant="secondary" size="sm" disabled={busy} aria-label={`還原 ${nameOf(row)}`} onClick={() => restore(row)}>還原</Button>
            </li>
          ))}
          {rows.every((row) => !row.deletedAt) ? <li className="text-sm text-base-300">沒有已刪除的{resourceName}</li> : null}
        </ul>
      ) : (
        <>
          <div role="group" aria-label={`新增${resourceName}`} className="admin-card space-y-3 p-4">
            <h2 className="font-semibold text-primary">新增{resourceName}</h2>
            <ManagedInputs fields={fields} values={draft} errors={errors.new} onChange={setDraft} />
            <Button type="button" disabled={busy} onClick={() => create()}>新增</Button>
          </div>
          {active.length === 0 ? <p className="text-sm text-base-300">目前沒有{resourceName}</p> : null}
          {active.map((row) => (
            <div key={row.id} role="group" aria-label={nameOf(row)} className="admin-card space-y-3 p-4">
              <ManagedInputs fields={fields} values={{ ...Object.fromEntries(fields.map((field) => [field.key, String(row[field.key] ?? "")])), enabled: row.enabled }}
                errors={errors[row.id]} onChange={(next) => patchRow(row.id, next as Partial<ManagedItem>)} />
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" disabled={busy} onClick={() => save(row)}>儲存</Button>
                {saved.isChanged(row) ? (
                  <Button type="button" size="sm" variant="ghost" disabled={busy}
                    onClick={() => unsaved.requestDiscard(() => patchRow(row.id, values(saved.original(row.id)!) as Partial<ManagedItem>))}>取消</Button>
                ) : null}
                <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={(event) => move(row.id, -1, event.currentTarget)}>上移</Button>
                <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={(event) => move(row.id, 1, event.currentTarget)}>下移</Button>
                <Button type="button" size="sm" variant="danger" disabled={busy} onClick={() => setPendingDelete(row)}>刪除</Button>
                {itemActions?.({ ...row, [nameKey]: nameOf(row) }, { unsaved: dirty, reload: unsaved.reloadDiscardingChanges })}
              </div>
            </div>
          ))}
        </>
      )}

      <ConfirmationDialog
        open={pendingDelete !== null}
        title={`確認刪除${resourceName}`}
        description={pendingDelete
          ? `即將刪除「${nameOf(pendingDelete)}」。${typeof deleteDescription === "function" ? deleteDescription(pendingDelete) : deleteDescription}`
          : ""}
        confirmLabel="確認刪除"
        pending={busy}
        onConfirm={() => pendingDelete && remove(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
      />
      {unsaved.dialog}
    </fieldset>
  );
}

function ManagedInputs({ fields, values, errors, onChange }: {
  fields: ManagedField[];
  values: ManagedValues;
  errors?: Errors;
  onChange: (values: ManagedValues) => void;
}) {
  const id = useId();
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {fields.map((field) => {
        const props = {
          id: `${id}-${field.key}`,
          className: "w-full admin-input",
          value: String(values[field.key] ?? ""),
          "aria-invalid": Boolean(errors?.[field.key]),
          "aria-describedby": errors?.[field.key] ? `${id}-${field.key}-error` : undefined,
          onChange: (event: { target: { value: string } }) => onChange({ ...values, [field.key]: event.target.value }),
        };
        const multiline = !field.options && field.multiline;
        return (
          <div key={field.key} className={`grid gap-1 ${multiline ? "md:col-span-2" : ""}`}>
            <label htmlFor={props.id} className="text-sm font-semibold text-primary">{field.label}</label>
            {field.options ? (
              <select {...props}>{field.options.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select>
            ) : multiline ? <textarea rows={2} maxLength={field.maxLength} {...props} /> : <input maxLength={field.maxLength} {...props} />}
            {errors?.[field.key] ? <span id={`${id}-${field.key}-error`} role="alert" className="text-sm text-danger">{errors[field.key]}</span> : null}
          </div>
        );
      })}
      <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
        <input type="checkbox" checked={values.enabled} onChange={(event) => onChange({ ...values, enabled: event.target.checked })} />
        啟用
      </label>
    </div>
  );
}
