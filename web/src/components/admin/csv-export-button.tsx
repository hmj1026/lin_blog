"use client";

import { useState } from "react";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";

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

export type CsvExportButtonProps = {
  /** 匯出網址；沒有 `body` 時以 GET 讀取。 */
  href: string;
  /** 不適合放在網址的篩選條件，改以 POST 送出。 */
  body?: Record<string, string>;
  title: string;
  /** 確認視窗內的不可逆提醒。 */
  description: string;
  fallbackFilename: string;
  save?: (file: Blob, filename: string) => void;
};

/** 確認後下載；由頁面讀取回應，失敗時留在原畫面顯示原因。 */
export function CsvExportButton({ href, body, title,description, fallbackFilename, save = saveFile }: CsvExportButtonProps) {
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setOpen(false);
    setBusy(true);
    setError(null);
    try {
      const response = await (body
        ? fetch(href, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        : fetch(href));
      if (!response.ok) return setError(await failureMessage(response));
      const filename = response.headers.get("Content-Disposition")?.split('filename="')[1]?.split('"')[0];
      // 中途中斷時 blob() 會失敗，不會存下不完整的檔案
      save(await response.blob(), filename || fallbackFilename);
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
      <ConfirmationDialog open={open} title={title} description={description}
        confirmLabel="確認匯出" onCancel={() => setOpen(false)} onConfirm={() => download()} />
    </>
  );
}
