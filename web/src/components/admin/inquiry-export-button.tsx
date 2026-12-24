"use client";

import { useState } from "react";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { IRREVERSIBLE_NOTICES } from "@/components/admin/irreversible-notice";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { INQUIRY_RETENTION_DAYS } from "@/modules/inquiries/client";

/** 以暫時的物件網址交給瀏覽器存檔，之後立即釋放。 */
function saveFile(file: Blob, filename: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** 失敗時回應是 JSON 或代理的錯誤頁；取不到訊息時用通用說明。 */
async function failureMessage(response: Response) {
  const body = await response.json().catch(() => null) as { message?: string } | null;
  return body?.message || "匯出失敗，請稍後再試";
}

/** `query` 是目前的篩選條件。下載由頁面讀取，失敗時留在原畫面顯示原因。 */
export function InquiryExportButton({ query, save = saveFile }: { query: string; save?: (file: Blob, filename: string) => void }) {
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setOpen(false);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/inquiries/export${query ? `?${query}` : ""}`);
      if (!response.ok) return setError(await failureMessage(response));
      const filename = response.headers.get("Content-Disposition")?.split('filename="')[1]?.split('"')[0];
      // 中途中斷時 blob() 會失敗，不會存下不完整的檔案
      save(await response.blob(), filename || "inquiries.csv");
    } catch {
      setError("匯出失敗，請稍後再試");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="button" variant="secondary" disabled={!hydrated || busy} onClick={() => setOpen(true)}>匯出 CSV</Button>
      {error ? <AdminFeedback tone="error" message={error} /> : null}
      <ConfirmationDialog open={open} title="確認匯出聯絡資料"
        description={`依目前篩選條件匯出。${IRREVERSIBLE_NOTICES.exportInquiries(INQUIRY_RETENTION_DAYS)}`}
        confirmLabel="確認匯出" onCancel={() => setOpen(false)} onConfirm={() => download()} />
    </>
  );
}
