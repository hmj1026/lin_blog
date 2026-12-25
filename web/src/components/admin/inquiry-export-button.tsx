"use client";

import { CsvExportButton, type CsvExportButtonProps } from "@/components/admin/csv-export-button";
import { IRREVERSIBLE_NOTICES } from "@/components/admin/irreversible-notice";
import { INQUIRY_RETENTION_DAYS } from "@/modules/inquiries/client";

/** `query` 是目前的篩選條件。 */
export function InquiryExportButton({ query, save }: { query: string; save?: CsvExportButtonProps["save"] }) {
  return (
    <CsvExportButton
      href={`/api/admin/inquiries/export${query ? `?${query}` : ""}`}
      title="確認匯出聯絡資料"
      description={`依目前篩選條件匯出。${IRREVERSIBLE_NOTICES.exportInquiries(INQUIRY_RETENTION_DAYS)}`}
      fallbackFilename="inquiries.csv"
      save={save}
    />
  );
}
