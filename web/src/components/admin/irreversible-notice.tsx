import type { ReactNode } from "react";

/**
 * 無法復原的操作與保存期限說明，集中在這裡讓確認視窗與頁面提示一致。
 * 期限一律由呼叫端傳入實際生效的設定，不在文案寫死。
 */
export const IRREVERSIBLE_NOTICES = {
  sendEmail: "信件寄出後無法收回。",
  startBackfill: (count: number) => `將寄信給 ${count} 位申請者，已寄出的信件無法收回；取消批次只會停止尚未寄出的部分。`,
  resumeBackfill: "恢復後會繼續寄信，已寄出的信件無法收回。",
  resetPassword: "舊密碼無法復原，只能再次重設。",
  pendingRetention: (onlineDays: number, deferredDays: number) =>
    `未確認的申請到期後，姓名與 Email 會永久刪除，無法復原。寄信開啟時的新申請保存 ${onlineDays} 天，寄信關閉時最長保存 ${deferredDays} 天；既有申請沿用提出時的期限。`,
  shortenRetention: (from: number, to: number) =>
    `保存期限由 ${from} 天縮短為 ${to} 天，適用於之後寄信關閉時的新申請。到期仍未確認的申請會永久刪除，無法復原。`,
  auditRetention: (days: number) => `活動紀錄保存 ${days} 天，到期後永久刪除，無法復原。`,
  revisionLimit: (limit: number) => `每個項目保留最近 ${limit} 筆，更早的紀錄會永久移除。`,
  inquiryRetention: (days: number) =>
    `聯絡資料收件滿 ${days} 天後永久清除，無法復原；封存、刪除或還原都不會延長期限。`,
  deleteInquiry: (lastDate: string) => `刪除後移入已刪除清單，可在 ${lastDate} 前還原；逾期後永久清除，無法復原。`,
  exportInquiries: (days: number) =>
    `匯出檔含聯絡者的個人資料，下載後無法收回，也不會在 ${days} 天後自動清除，請自行依期限刪除。`,
  exportSubscribers: "匯出檔含訂閱者的個人資料，下載後無法收回，且不受網站保存期限控制，請自行妥善保管與刪除。",
  eraseSubscriber:
    "永久刪除後無法還原，訂閱資料與相關寄送工作一併移除，原有的確認與管理連結失效。資料庫備份中的副本依備份輪替週期清除。",
  resendNotification: "信件寄出後無法收回；先前的通知若已送達，管理信箱會收到重複的信。",
} as const;

/** 以文字標明「無法復原」，不只依賴顏色。 */
export function IrreversibleNotice({ children }: { children: ReactNode }) {
  return (
    <span role="note" className="block rounded-lg border border-warning-line bg-warning-soft p-3 text-sm text-warning">
      <strong>注意：</strong>{children}
    </span>
  );
}
