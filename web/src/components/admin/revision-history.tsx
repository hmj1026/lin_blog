"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage, isApiSuccess, parseApiResponse } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import type { RevisionResource } from "@/modules/revisions";
import { REVISION_LIMIT, SINGLETON_ID } from "@/modules/revisions/client";
import { AdminDialog } from "./admin-dialog";
import { AdminFeedback } from "./admin-feedback";
import { ConfirmationDialog } from "./confirmation-dialog";
import { IRREVERSIBLE_NOTICES } from "./irreversible-notice";

type Revision = { id: number; kind: "UPDATE" | "RESTORE" | "MERGE"; actor: string | null; createdAt: string };
type Detail = Revision & { changes: Array<{ label: string; revision: string; current: string }> };
type Props = {
  resource: RevisionResource;
  resourceId?: string;
  /** 項目名稱，用於標題與按鈕說明。 */
  name: string;
  /** 畫面上有未儲存內容時，還原前說明會遺失。 */
  unsaved: boolean;
  /** 還原後重新載入頁面，取得還原後的內容。 */
  onReload: () => void;
  size?: "sm" | "md";
  /** 有草稿流程的頁面：還原只放進草稿；exists 表示目前有未發布的草稿。 */
  draft?: { exists: boolean };
};

const KIND_LABELS = { UPDATE: "修改前", RESTORE: "還原前", MERGE: "合併到其他項目" };

async function request<T>(url: string, fallback: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const json = await parseApiResponse<T>(response);
  if (!isApiSuccess(response, json)) throw Object.assign(new Error(getApiErrorMessage(json, fallback)), { status: response.status });
  return json.data;
}

const messageOf = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

/** 檢視某個項目先前的內容，並在比較差異後還原。 */
export function RevisionHistory({ resource, resourceId = SINGLETON_ID, name, unsaved, onReload, size = "md", draft }: Props) {
  const url = `/api/revisions/${resource}/${encodeURIComponent(resourceId)}`;
  // 開啟後才由其他人建立的草稿，由伺服器回應告知
  const [draftFound, setDraftFound] = useState(false);
  const replaceDraft = Boolean(draft?.exists || draftFound);
  const [open, setOpen] = useState(false);
  const [revisions, setRevisions] = useState<Revision[] | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [restored, setRestored] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setOpen(true);
    setRevisions(null);
    setDetail(null);
    setError(null);
    try {
      setRevisions(await request<Revision[]>(url, "變更紀錄載入失敗"));
    } catch (error) {
      setError(messageOf(error, "變更紀錄載入失敗"));
    }
  }

  async function toggle(id: number) {
    setError(null);
    if (detail?.id === id) return setDetail(null);
    setBusy(true);
    try {
      setDetail(await request<Detail>(`${url}/${id}`, "變更內容載入失敗"));
    } catch (error) {
      setError(messageOf(error, "變更內容載入失敗"));
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (!detail) return;
    setBusy(true);
    setError(null);
    let askAgain = false;
    try {
      await request(`${url}/${detail.id}`, "還原失敗", {
        method: "POST",
        ...(draft ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ replaceDraft }) } : {}),
      });
      setRestored(true);
    } catch (error) {
      askAgain = (error as { status?: number }).status === 428;
      if (askAgain) setDraftFound(true);
      else setError(messageOf(error, "還原失敗"));
    } finally {
      setBusy(false);
      setConfirming(askAgain);
    }
  }

  const close = () => (restored ? onReload() : setOpen(false));

  return (
    <>
      <Button type="button" variant="ghost" size={size} aria-label={`${name} 變更紀錄`} onClick={load}>變更紀錄</Button>
      <AdminDialog open={open} title={`${name} 變更紀錄`} size="medium" dismissible={!busy} onClose={close}
        actions={<Button type="button" size="sm" variant="secondary" disabled={busy} onClick={close}>{restored ? "重新載入頁面" : "關閉"}</Button>}>
        <div className="space-y-4 overflow-y-auto p-4">
          <p className="text-sm text-base-300">
            保存的是每次變更前的內容。{IRREVERSIBLE_NOTICES.revisionLimit(REVISION_LIMIT)}
          </p>
          {error ? <AdminFeedback tone="error" message={error} onRetry={revisions ? undefined : load} /> : null}
          {restored ? (
            <AdminFeedback tone="success" message={draft
              ? "已放進草稿，前台沒有改變。確認內容後再發布。"
              : "已還原。還原前的內容也保留在變更紀錄中。"} />
          ) : null}
          {!restored && !revisions && !error ? <p role="status">載入中…</p> : null}
          {!restored && revisions?.length === 0 ? <p>目前沒有變更紀錄。此功能啟用前的變更沒有保存。</p> : null}
          {!restored && revisions?.length ? (
            <ul className="space-y-3">
              {revisions.map((revision) => (
                <li key={revision.id} className="rounded-lg border border-line p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm">
                      <span className="font-semibold">{KIND_LABELS[revision.kind]}</span>
                      {" · "}{formatDateTime(new Date(revision.createdAt))}{" · "}{revision.actor ?? "未知操作者"}
                    </p>
                    {revision.kind === "MERGE" ? null : (
                      <Button type="button" size="sm" variant="secondary" disabled={busy} aria-expanded={detail?.id === revision.id}
                        aria-label={`檢視 ${formatDateTime(new Date(revision.createdAt))} 的內容`} onClick={() => toggle(revision.id)}>
                        {detail?.id === revision.id ? "收合" : "檢視"}
                      </Button>
                    )}
                  </div>
                  {detail?.id === revision.id ? <RevisionChanges detail={detail} busy={busy} onRestore={() => setConfirming(true)} /> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </AdminDialog>
      <ConfirmationDialog
        open={confirming}
        title="確認還原"
        description={`${draft
          ? `選取的內容會放進「${name}」的草稿，前台不變，發布後才公開。${replaceDraft ? "現有的未發布草稿會被取代。" : ""}`
          : `將以選取的內容取代「${name}」目前的內容並立即生效。還原前的內容會保留在變更紀錄，可以再還原。`
        }${unsaved ? "畫面上尚未儲存的輸入會遺失。" : ""}`}
        confirmLabel="確認還原"
        pending={busy}
        onConfirm={restore}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

function RevisionChanges({ detail, busy, onRestore }: { detail: Detail; busy: boolean; onRestore: () => void }) {
  if (detail.changes.length === 0) return <p className="mt-3 text-sm">與目前內容相同，不需還原。</p>;
  return (
    <div className="mt-3 space-y-3 text-sm">
      <p>還原後會改變 {detail.changes.length} 項：</p>
      <dl className="space-y-3">
        {detail.changes.map((change) => (
          <div key={change.label} className="rounded-lg bg-base-50 p-3">
            <dt className="font-semibold">{change.label}</dt>
            <dd className="mt-1 grid gap-2 sm:grid-cols-2">
              <ChangeValue label="目前" value={change.current} />
              <ChangeValue label="還原為" value={change.revision} />
            </dd>
          </div>
        ))}
      </dl>
      <Button type="button" size="sm" disabled={busy} onClick={onRestore}>還原成這個內容</Button>
    </div>
  );
}

function ChangeValue({ label, value }: { label: string; value: string }) {
  return (
    <span className="min-w-0">
      <span className="block text-xs text-base-300">{label}</span>
      <span className="block max-h-40 overflow-y-auto whitespace-pre-wrap break-words" tabIndex={value.length > 300 ? 0 : undefined}>{value}</span>
    </span>
  );
}
