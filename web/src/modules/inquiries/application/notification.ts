import type { EmailMessage } from "@/lib/email/resend";
import { badRequest, notFoundError } from "@/lib/errors";
import type { NotifyStatus } from "../domain/inquiry";
import type { InquiryRecord, InquiryRepository, InquirySettings, InquirySettingsRepository } from "./ports";

export type NotificationTransport = {
  siteUrl: string;
  send(message: EmailMessage, options: { idempotencyKey: string }): Promise<{ status: "sent" | "failed" | "unknown" }>;
};

export type NotificationInactiveReason = "switch-off" | "no-recipient" | "mail-not-configured";

type Dependencies = {
  inquiries: InquiryRepository;
  settings: InquirySettingsRepository;
  /** 寄信設定不齊時回傳 null。 */
  transport: () => NotificationTransport | null;
  now: () => Date;
  warn: (event: string, context: { inquiryId: string; code: string }) => void;
};

const escapeHtml = (value: string) => value
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** 只放邀約類型、收件時間與後台連結，不含任何訪客資料。 */
function renderNotification(record: InquiryRecord, recipient: string, siteUrl: string): EmailMessage {
  const link = new URL(`/admin/inquiries/${encodeURIComponent(record.id)}`, siteUrl).toString();
  const receivedAt = record.createdAt.toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .replace(/\//g, "-");
  const lines = [`邀約類型：${record.typeName}`, `收件時間：${receivedAt}（台灣時間）`];
  return {
    to: recipient,
    subject: "收到新的合作聯絡",
    text: `${lines.join("\n")}\n\n請登入後台查看：${link}`,
    html: `${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("")}<p><a href="${escapeHtml(link)}">登入後台查看</a></p>`,
  };
}

export function createInquiryNotification(deps: Dependencies) {
  function inactiveReasons(settings: InquirySettings, transport: NotificationTransport | null) {
    const checks: Array<[boolean, NotificationInactiveReason]> = [
      [!settings.inquiryNotifyEnabled, "switch-off"],
      [!settings.inquiryNotifyEmail, "no-recipient"],
      [!transport, "mail-not-configured"],
    ];
    return checks.filter(([failed]) => failed).map(([, reason]) => reason);
  }

  /** 寄送並記錄結果；寄送失敗或例外都回傳 FAILED。 */
  async function deliver(record: InquiryRecord, idempotencyKey: string): Promise<NotifyStatus> {
    const settings = await deps.settings.get();
    const transport = deps.transport();
    if (inactiveReasons(settings, transport).length > 0) {
      await deps.inquiries.setNotifyStatus(record.id, "DISABLED");
      return "DISABLED";
    }
    let status: NotifyStatus = "FAILED";
    try {
      const message = renderNotification(record, settings.inquiryNotifyEmail!, transport!.siteUrl);
      if ((await transport!.send(message, { idempotencyKey })).status === "sent") status = "SENT";
    } catch (error) {
      deps.warn("contact.notification_failed", { inquiryId: record.id, code: error instanceof Error ? error.name : "UNKNOWN" });
    }
    await deps.inquiries.setNotifyStatus(record.id, status);
    return status;
  }

  return {
    async status() {
      const reasons = inactiveReasons(await deps.settings.get(), deps.transport());
      return { active: reasons.length === 0, reasons };
    },

    /** 收件後呼叫；任何失敗只記錄，不影響已保存的聯絡。 */
    async notify(inquiryId: string): Promise<void> {
      try {
        const record = await deps.inquiries.findById(inquiryId, deps.now());
        if (record) await deliver(record, `inquiry-notify-${record.id}`);
      } catch (error) {
        deps.warn("contact.notification_failed", { inquiryId, code: error instanceof Error ? error.name : "UNKNOWN" });
      }
    },

    async resend(inquiryId: string): Promise<NotifyStatus> {
      const record = await deps.inquiries.findById(inquiryId, deps.now());
      if (!record || record.deletedAt) throw notFoundError("找不到這筆聯絡");
      const reasons = inactiveReasons(await deps.settings.get(), deps.transport());
      if (reasons.length > 0) throw badRequest("通知尚未啟用，請先完成通知設定");
      return deliver(record, `inquiry-notify-${record.id}-${deps.now().getTime()}`);
    },
  };
}
