import type {
  TransactionalEmailMessage,
  TransactionalEmailSender,
} from "@/modules/newsletter/application/ports";

/** 僅供測試注入的 in-memory Email sender 與完整訊息紀錄。 */
export function createFakeTransactionalEmailSender() {
  const messages: TransactionalEmailMessage[] = [];
  const sender: TransactionalEmailSender = {
    idempotent: true,
    async send(message) {
      messages.push(message);
      return { status: "sent" };
    },
  };
  return { sender, messages };
}
