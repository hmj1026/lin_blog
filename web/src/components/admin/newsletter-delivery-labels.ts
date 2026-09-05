/** 後台工作彙總與管理者測試共用的狀態名稱。 */
export const newsletterDeliveryLabels: Record<string, string> = {
  RETRYABLE: "等待安全重試", QUEUED: "待寄送", SENDING: "處理中", ACCEPTED: "Provider 已接受", FAILED: "寄送失敗，已停止重試", UNKNOWN: "結果不明，需核對", CANCELLED: "已略過", EXPIRED: "已到期",
};
