"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";
import { formatTaipeiDateTime } from "@/lib/format";
import { AdminFeedback } from "../admin-feedback";
import { ConfirmationDialog } from "../confirmation-dialog";
import type { DraftMeta } from "../use-draft";

/** 未公開的文章在公開期間留下的變更（例如退版期間下架）；不捨棄會一直擋住刪除它引用的圖片。 */
export function LeftoverDraftNotice({ postId, draft, noun }: { postId: string; draft: DraftMeta; noun: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [discarded, setDiscarded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (discarded) return null;

  async function discard() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/posts/${postId}/draft`, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision: draft.revision }),
      });
      const json = await parseApiResponse<null>(response);
      if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "捨棄變更失敗"));
      setDiscarded(true);
    } catch (cause) {
      setError(requestErrorMessage(cause, "捨棄變更失敗"));
    } finally {
      setBusy(false);
      setOpen(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-warning-line bg-warning-soft p-3 text-sm text-warning">
      <p>
        這篇{noun}在公開期間留下一份未發布的變更（最後編輯者：{draft.editorName ?? "未知"}{draft.updatedAt ? `，${formatTaipeiDateTime(new Date(draft.updatedAt))}` : ""}），
        不包含在下方內容中，並會保留它使用的圖片。重新公開後可以接續編輯；不需要時請捨棄。
      </p>
      {error ? <AdminFeedback tone="error" message={error} /> : null}
      <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setOpen(true)}>捨棄殘留的變更</Button>
      <ConfirmationDialog open={open} title="捨棄殘留的變更" description={`捨棄後無法復原；這篇${noun}目前的內容不受影響。`}
        confirmLabel="確認捨棄" pending={busy} onConfirm={discard} onCancel={() => setOpen(false)} />
    </div>
  );
}
