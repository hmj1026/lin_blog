"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";
import { AdminFeedback } from "./admin-feedback";
import { AdminPageHeader } from "./admin-page-header";
import { ConfirmationDialog } from "./confirmation-dialog";

/** 草稿格式損壞時無法編輯，捨棄後回到工具原本的內容。 */
export function UnreadableToolDraft({ id, revision }: { id: string; revision: number }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function discard() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/tools/${id}/draft`, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision }),
      });
      const result = await parseApiResponse<null>(response);
      if (isApiSuccess(response, result)) router.refresh();
      else setError(getApiErrorMessage(result, "捨棄草稿失敗"));
    } catch (cause) {
      setError(requestErrorMessage(cause, "捨棄草稿失敗"));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <div className="space-y-4">
      <AdminPageHeader title="編輯工具" />
      <p role="alert" className="admin-card p-4">草稿內容無法解析，無法編輯。捨棄草稿後會回到上次上架（從未上架則是剛建立）時的內容。</p>
      {error && <AdminFeedback tone="error" message={error} />}
      <Button type="button" disabled={busy} onClick={() => setConfirming(true)}>捨棄草稿</Button>
      <ConfirmationDialog open={confirming} title="捨棄草稿" description="草稿無法復原。" confirmLabel="確認捨棄"
        pending={busy} onConfirm={() => void discard()} onCancel={() => setConfirming(false)} />
    </div>
  );
}
