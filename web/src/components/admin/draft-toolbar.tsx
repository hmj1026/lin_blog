"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatTaipeiDateTime } from "@/lib/format";
import { AdminFeedback } from "./admin-feedback";
import { ConfirmationDialog } from "./confirmation-dialog";
import { takeReloadNotice } from "./reload-notice";
import { StatusBadge } from "./status-badge";
import type { Draft } from "./use-draft";

function statusText(draft: Draft, noun: string, unchanged: boolean, unpublished: boolean) {
  if (draft.busy === "save") return "儲存中…";
  if (draft.dirty) return "尚未儲存";
  if (unpublished && !draft.hasDraft) return "尚未上架";
  if (draft.published) return "已發布";
  if (draft.hasDraft && unchanged) return `${noun}與公開內容相同`;
  return draft.hasDraft ? `${noun}已儲存` : "沒有未發布的變更";
}

/** 保留換行的確認說明。 */
const lines = (...texts: Array<string | undefined>) =>
  <span className="whitespace-pre-line break-words">{texts.filter(Boolean).join("\n")}</span>;

/** 草稿狀態、發布與捨棄、儲存失敗與衝突的處理。 */
export function DraftToolbar({ draft, noun = "草稿", canPublish, validate = () => true, publishWarning, publishWarningTitle = "發布會改變頁面是否公開", onRejected, unchanged = false, overwriteDetail, reloadPublic, publishLabel = "發布", allowPublishWithoutDraft = false, unpublished = false }: {
  draft: Draft; canPublish: boolean;
  publishLabel?: string;
  /** 內容目前沒有公開：不提公開版本的差異。 */
  unpublished?: boolean;
  allowPublishWithoutDraft?: boolean;
  /** 畫面上的內容和公開的相同；有草稿也不標示未發布的變更。 */
  unchanged?: boolean;
  /** 公開內容已更新時的說明，指出哪些項目會被取代；沒給時用伺服器的訊息。 */
  overwriteDetail?: string;
  /** 有給表示新的公開內容還沒讀回來：此時不能確認覆寫，可用它重新讀取。 */
  reloadPublic?: () => void;
  /** 未發布內容的稱呼；文章另有「草稿」狀態，須用別的詞區分。 */
  noun?: string;
  /** 發布前檢查畫面上的欄位；回傳 false 時不送出，由呼叫端指出要補的欄位。 */
  validate?: () => boolean;
  /** 發布會造成的影響，可分行；有內容時須確認才送出。 */
  publishWarning?: string;
  publishWarningTitle?: string;
  /** 伺服器以特定代碼拒絕發布，且確認視窗已關閉後呼叫；由呼叫端移到要處理的欄位。 */
  onRejected?: (code: string) => void;
}) {
  const [warning, setWarning] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  // 發布中按鈕停用而失去焦點，確認視窗關閉後交還
  const [publishButton, setPublishButton] = useState<HTMLElement | null>(null);
  const [replacing, setReplacing] = useState(false);
  const status = useRef<HTMLParagraphElement>(null);
  const [notice, setNotice] = useState<HTMLDivElement | null>(null);
  // 衝突提示固定在畫面底部：頁尾與捲動定位都留出等高的空間，欄位才不會被蓋住
  useEffect(() => {
    if (!notice) return;
    const host = notice.closest("main") ?? document.body;
    const root = document.documentElement;
    const reserve = () => {
      // 加上提示與畫面底部的間距
      const space = `${notice.offsetHeight + 32}px`;
      host.style.paddingBottom = space;
      root.style.scrollPaddingBottom = space;
    };
    reserve();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reserve);
    observer?.observe(notice);
    return () => {
      observer?.disconnect();
      host.style.paddingBottom = "";
      root.style.scrollPaddingBottom = "";
    };
  }, [notice]);
  const loadLatest = `載入最新${noun}`;
  const blocked = (!draft.hasDraft && !allowPublishWithoutDraft) || draft.dirty || draft.busy !== null || draft.conflict !== null || draft.unavailable !== null;

  // 發布後按鈕停用，焦點會掉到頁面開頭；等確認視窗關閉再移到狀態文字。使用者已在編輯其他欄位時不搶焦點
  const settled = draft.published && !warning && draft.overwrite === null;
  useEffect(() => {
    const active = document.activeElement;
    if (settled && (active === document.body || active === publishButton)) status.current?.focus();
  }, [settled, publishButton]);

  const rejected = warning || draft.overwrite !== null ? null : draft.actionErrorCode;
  const reject = useEffectEvent((code: string) => onRejected?.(code));
  useEffect(() => {
    if (rejected) reject(rejected);
  }, [rejected]);

  // 捨棄後整頁重新載入，焦點會回到頁面開頭；移到顯示目前狀態的文字
  useEffect(() => {
    if (takeReloadNotice()) status.current?.focus();
  }, []);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 admin-card p-4">
        <div className="mr-auto space-y-1 text-sm">
          {/* 不用 role="status"：同頁另有操作結果訊息，狀態列只需朗讀變化 */}
          <p ref={status} tabIndex={-1} aria-live="polite" className="font-semibold text-primary">{statusText(draft, noun, unchanged, unpublished)}</p>
          {!unpublished && draft.hasDraft && (draft.dirty || !unchanged) && (
            <p className="flex flex-wrap items-center gap-2 text-base-300">
              <StatusBadge tone="warning">有未發布的變更</StatusBadge>
              <span>
                最後編輯者：{draft.editorName ?? "未知"}
                {draft.updatedAt ? `（${formatTaipeiDateTime(new Date(draft.updatedAt))}）` : ""}
              </span>
            </p>
          )}
          {!canPublish && <p className="text-base-300">發布需由管理者執行。</p>}
        </div>
        {draft.hasDraft && (
          <Button type="button" variant="ghost" disabled={draft.busy !== null} onClick={() => setDiscarding(true)}>
            捨棄{noun}
          </Button>
        )}
        {canPublish && (
          // 不可直接傳入 draft.publish：點擊事件會被當成同意的版本號
          <Button type="button" disabled={blocked} onClick={(event) => {
            if (!validate()) return;
            setPublishButton(event.currentTarget);
            if (publishWarning) setWarning(true);
            else void draft.publish();
          }}>
            {draft.busy === "publish" ? "發布中…" : publishLabel}
          </Button>
        )}
      </div>

      {draft.failure && (
        <AdminFeedback tone="error" message={draft.failure} onRetry={() => void draft.save()}
          retryLabel={draft.paused ? "移除格式並儲存" : undefined} />
      )}
      {draft.actionError && <AdminFeedback tone="error" message={draft.actionError} />}
      {draft.skipped.length > 0 && (
        <AdminFeedback tone="info" message={`以下分類或標籤已刪除，發布時略過：${draft.skipped.join("、")}。如需使用，請先從垃圾桶復原。`} />
      )}
      {draft.unavailable && (
        <div className="space-y-2">
          <AdminFeedback tone="error" message={draft.unavailable} />
          <Button type="button" variant="secondary" disabled={draft.busy !== null} onClick={draft.unsaved.requestReload}>重新載入</Button>
        </div>
      )}
      {draft.conflict && (
        // 固定在可見範圍：在頁面下方編輯的人也看得到；由 role="alert" 宣告，不搬移焦點
        // 層級低於手機導覽抽屜
        <div ref={setNotice} data-conflict className="fixed inset-x-4 bottom-4 z-30 mx-auto max-h-[60vh] max-w-2xl space-y-2 overflow-y-auto rounded-xl border border-line bg-surface p-2 shadow-soft">
          <AdminFeedback tone="error" message={`${draft.conflict}。你的輸入還在畫面上，尚未覆蓋任何人的內容。`} />
          {draft.replacing && <p role="status" className="px-2 text-sm text-primary">正在以你的內容取代…</p>}
          {draft.replaceError && <AdminFeedback tone="error" message={draft.replaceError} />}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={draft.busy !== null} onClick={() => draft.unsaved.requestReloadLatest(loadLatest)}>
              {loadLatest}
            </Button>
            <Button type="button" variant="secondary" disabled={draft.busy !== null} onClick={() => setReplacing(true)}>
              以我的內容取代
            </Button>
          </div>
        </div>
      )}

      <ConfirmationDialog
        open={replacing}
        title="以我的內容取代"
        description="對方尚未發布的修改會被你畫面上的內容取代，無法復原。如果對方已經發布，之後你發布時可能取代他已公開的內容。"
        confirmLabel="確認取代"
        onConfirm={() => {
          setReplacing(false);
          void draft.replaceWithMine();
        }}
        onCancel={() => setReplacing(false)}
      />
      <ConfirmationDialog
        open={discarding}
        title={`捨棄${noun}`}
        description={unpublished
          ? `捨棄後編輯畫面回到上次上架時的內容（從未上架則是剛建立時），${noun}無法復原。`
          : `捨棄後編輯畫面回到目前公開的內容，${noun}無法復原。`}
        confirmLabel="確認捨棄"
        // 儲存進行中時捨棄會被略過，須等它完成
        pending={draft.busy !== null}
        onConfirm={async () => {
          await draft.discard();
          setDiscarding(false);
        }}
        onCancel={() => setDiscarding(false)}
      />
      <ConfirmationDialog
        open={warning}
        title={publishWarningTitle}
        returnFocus={publishButton}
        description={lines(publishWarning)}
        confirmLabel="確認發布"
        pending={draft.busy !== null}
        onConfirm={async () => {
          await draft.publish();
          setWarning(false);
        }}
        onCancel={() => setWarning(false)}
      />
      <ConfirmationDialog
        open={draft.overwrite !== null}
        title="公開內容已更新"
        returnFocus={publishButton}
        description={reloadPublic ? (
          <>
            <span role="status">正在讀取最新的公開內容…讀到後才會列出要取代的項目。</span>
            <Button type="button" size="sm" variant="secondary" className="mt-2 block" onClick={reloadPublic}>重新讀取</Button>
          </>
        ) : lines(overwriteDetail ?? draft.overwrite?.message, publishWarning)}
        confirmLabel="仍要發布"
        // 發布送出的是已儲存的草稿，有未存的修改時不可確認；取消只在發布中停用
        pending={draft.busy === "publish"}
        confirmDisabled={draft.busy !== null || draft.dirty || reloadPublic !== undefined}
        onConfirm={() => void draft.publish(draft.overwrite?.publicRevision)}
        onCancel={draft.dismissOverwrite}
      />
      {draft.unsaved.dialog}
    </div>
  );
}
