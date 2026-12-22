/** 已授權的寄送尚未結束；呼叫端須離開交易等待，不能提前回報 mutation 生效。 */
export class NewsletterDeliveryBusy extends Error {
  constructor() { super("Newsletter delivery is still active"); }
}

/** 短暫等待只發生在交易外；正常 HTTP 至多五秒，lease 到期可解除中斷後的阻塞。 */
export async function afterActiveDelivery<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      if (!(error instanceof NewsletterDeliveryBusy) || attempt >= 600) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, 100));
    }
  }
}
