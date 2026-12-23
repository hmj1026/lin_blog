/** 批次控制只處理排程授權，不修改訂閱關係。 */
export type BackfillBatchAction = "pause" | "resume" | "cancel";
/** 補寄批次的進度與暫停原因；只含統計，不含收件人。 */
export type BackfillBatchResult = {
  id: string; status: string; included: number; skipped: number; counts: Record<string, number>;
  createdAt: Date; updatedAt: Date; progressAt: Date; pauseCode: string | null;
};

/** 開始與控制均由 repository 在相同 worker 鎖內完成原子重查。 */
export interface NewsletterBackfillBatchRepository {
  start(input: { id: string; previewId: string; actorId: string; fingerprint: string; clock: () => Date }): Promise<string>;
  control(input: { id: string; actorId: string; action: BackfillBatchAction; fingerprint: string | null; clock: () => Date }): Promise<void>;
  get(id: string): Promise<BackfillBatchResult | null>;
  list(): Promise<BackfillBatchResult[]>;
}

/** 預覽或批次狀態已改變，呼叫端須重新整理。 */
export class NewsletterBatchConflict extends Error {
  constructor() { super("Newsletter batch cannot be changed in its current state"); }
}

/** 只接受伺服器快照識別與已驗證操作者，沒有任意收件人入口。 */
export function createNewsletterBackfillBatch(deps: {
  repo: NewsletterBackfillBatchRepository; now: () => Date; createId: () => string; authorize: () => Promise<string>;
}) {
  /** 每次重新讀取安全 aggregate，批次不存在時不回傳空成功。 */
  async function get(id: string) {
    const batch = await deps.repo.get(id);
    if (!batch) throw new NewsletterBatchConflict();
    return batch;
  }
  return {
    get, list: () => deps.repo.list(),
    /** 成功測試僅在開始／恢復檢查，執行中的批次不每天失效。 */
    async start(input: { previewId: string; actorId: string }) {
      const fingerprint = await deps.authorize();
      return get(await deps.repo.start({ ...input, id: deps.createId(), fingerprint, clock: deps.now }));
    },
    /** 已在途工作不可撤回；取消只停止尚未開始的工作。 */
    async control(input: { id: string; action: BackfillBatchAction; actorId: string }) {
      const fingerprint = input.action === "resume" ? await deps.authorize() : null;
      await deps.repo.control({ ...input, fingerprint, clock: deps.now });
      return get(input.id);
    },
  };
}
