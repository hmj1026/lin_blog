"use client";

import { useState } from "react";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { IRREVERSIBLE_NOTICES } from "@/components/admin/irreversible-notice";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { INQUIRY_RETENTION_DAYS } from "@/modules/inquiries/client";

/** 由瀏覽器直接下載，不把檔案內容讀進頁面。 */
const assign = (url: string) => window.location.assign(url);

/** `query` 是目前的篩選條件。 */
export function InquiryExportButton({ query, download = assign }: { query: string; download?: (url: string) => void }) {
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="secondary" disabled={!hydrated} onClick={() => setOpen(true)}>匯出 CSV</Button>
      <ConfirmationDialog open={open} title="確認匯出聯絡資料"
        description={`依目前篩選條件匯出。${IRREVERSIBLE_NOTICES.exportInquiries(INQUIRY_RETENTION_DAYS)}`}
        confirmLabel="確認匯出" onCancel={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          download(`/api/admin/inquiries/export${query ? `?${query}` : ""}`);
        }} />
    </>
  );
}
