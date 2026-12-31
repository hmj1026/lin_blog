import type { InquiryStatus } from "@/modules/inquiries/client";
import type { StatusTone } from "./status-badge";

export const INQUIRY_STATUS_TONES: Record<InquiryStatus, StatusTone> = {
  UNREAD: "warning", READ: "neutral", REPLIED: "info", DECLINED: "neutral", ARCHIVED: "neutral",
};
