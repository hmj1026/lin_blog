import Link from "next/link";
import { IRREVERSIBLE_NOTICES, IrreversibleNotice } from "@/components/admin/irreversible-notice";
import { StatusBadge } from "@/components/admin/status-badge";
import { AdminTable } from "@/components/admin/table";
import { buttonStyles } from "@/components/ui/button-styles";
import { formatTaipeiDate, formatTaipeiDateTime } from "@/lib/format";
import { INQUIRY_RETENTION_DAYS, INQUIRY_STATUS_LABELS, type InquiryStatus } from "@/modules/inquiries/client";
import { InquiryRestoreButton } from "./inquiry-restore-button";
import { INQUIRY_STATUS_TONES } from "./inquiry-status";

export type InquiryRow = {
  id: string;
  name: string;
  maskedEmail: string;
  typeName: string;
  status: InquiryStatus;
  createdAt: Date;
  expiresAt: Date;
  deletedAt: Date | null;
  expiringSoon: boolean;
};

const minute = (date: Date) => formatTaipeiDateTime(date).slice(0, 16);

export function InquiryList({ items, deleted, lastPurgedAt }: { items: InquiryRow[]; deleted: boolean; lastPurgedAt: Date | null }) {
  return (
    <div className="space-y-4">
      <IrreversibleNotice>{IRREVERSIBLE_NOTICES.inquiryRetention(INQUIRY_RETENTION_DAYS)}</IrreversibleNotice>
      <p className="text-sm text-base-300">{lastPurgedAt ? `最近一次清除：${minute(lastPurgedAt)}` : "尚未執行過清除，請確認排程維護工作。"}</p>
      <AdminTable ariaLabel="合作聯絡資料表">
        <thead className="bg-base-100 text-left text-base-300">
          <tr>
            {["收件時間", "稱呼", "Email", "邀約類型", "狀態", "清除日期", "動作"].map((title) => (
              <th key={title} className="whitespace-nowrap px-3 py-3">{title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="border-t border-line">
              <td className="whitespace-nowrap px-3 py-3">{minute(item.createdAt)}</td>
              <td className="min-w-32 break-all px-3 py-3">{item.name}</td>
              <td className="whitespace-nowrap px-3 py-3">{item.maskedEmail}</td>
              <td className="px-3 py-3">{item.typeName}</td>
              <td className="px-3 py-3"><StatusBadge tone={INQUIRY_STATUS_TONES[item.status]}>{INQUIRY_STATUS_LABELS[item.status]}</StatusBadge></td>
              <td className="whitespace-nowrap px-3 py-3">
                {formatTaipeiDate(item.expiresAt)}
                {item.expiringSoon ? <span className="mt-1 block"><StatusBadge tone="danger">14 天內清除</StatusBadge></span> : null}
              </td>
              <td className="px-3 py-3">
                <div className="flex gap-2">
                  <Link href={`/admin/inquiries/${item.id}` as never} aria-label={`查看 ${item.name} 的聯絡`} className={buttonStyles({ variant: "secondary", size: "sm" })}>查看</Link>
                  {deleted ? <InquiryRestoreButton id={item.id} name={item.name} /> : null}
                </div>
              </td>
            </tr>
          ))}
          {items.length === 0 ? (
            <tr><td colSpan={7} className="px-4 py-6 text-center text-base-300">沒有符合條件的聯絡</td></tr>
          ) : null}
        </tbody>
      </AdminTable>
    </div>
  );
}
