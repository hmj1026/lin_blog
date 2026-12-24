import { z } from "zod";
import { ApiException, notFoundError } from "@/lib/errors";
import { flag, integer } from "@/lib/validations/fields";
import type { DraftPage } from "../domain";
import type { DraftContentRules, DraftRecord, PageDraftRepository } from "./ports";

/** 狀態碼與媒體衝突的 409 分開，畫面才能分辨處理方式。 */
const staleDraft = () => new ApiException("草稿已被其他人修改、發布或捨棄", 412);
const needsConfirmation = (message: string) => new ApiException(message, 428);

const revisionNumber = integer.min(0);
const saveSchema = z.object({ content: z.unknown(), revision: revisionNumber, publicRevision: revisionNumber.optional() });
const publishSchema = z.object({ revision: revisionNumber, confirm: flag.optional() });
const discardSchema = z.object({ revision: revisionNumber });

/** 呼叫端看過的草稿必須仍是最新的；沒有草稿時修訂號為 0。 */
function assertCurrent(draft: DraftRecord | null, revision: number) {
  if ((draft?.revision ?? 0) !== revision) throw staleDraft();
}

export function createPageDraftUseCases({ repo, rules }: {
  repo: PageDraftRepository;
  rules: Record<DraftPage, DraftContentRules>;
}) {
  return {
    get: (page: DraftPage) => repo.get(page),
    publicRevision: (page: DraftPage) => repo.publicRevision(page),

    async save(page: DraftPage, payload: unknown, editorId: string | null) {
      const input = saveSchema.parse(payload);
      const content = rules[page].parseDraft(input.content);
      return repo.locked(page, async (session) => {
        const draft = await session.get();
        assertCurrent(draft, input.revision);
        return session.put({
          content,
          // 基準取內容來源中最舊的公開版本：以自己的內容取代他人較新的草稿時，內容仍是依舊版本編輯的
          baseRevision: draft
            ? Math.min(draft.baseRevision, input.publicRevision ?? draft.baseRevision)
            : input.publicRevision ?? await session.publicRevision(),
          restored: draft?.restored ?? false,
          editorId,
        });
      });
    },

    async discard(page: DraftPage, payload: unknown) {
      const { revision } = discardSchema.parse(payload);
      await repo.locked(page, async (session) => {
        assertCurrent(await session.get(), revision);
        await session.delete();
      });
    },

    /** 把舊版本放進草稿；已有草稿時須同意取代。 */
    async restore(page: DraftPage, content: unknown, { replace, editorId }: { replace: boolean; editorId: string | null }) {
      const parsed = rules[page].parseDraft(content);
      return repo.locked(page, async (session) => {
        if (!replace && await session.get()) throw needsConfirmation("現有的未發布草稿會被取代，請確認後再還原");
        return session.put({ content: parsed, baseRevision: await session.publicRevision(), restored: true, editorId });
      });
    },

    /** 驗證、保留發布前內容、寫入公開資料、刪除草稿，全部在同一交易內。回傳寫入的內容。 */
    async publish(page: DraftPage, payload: unknown, actorId: string | null) {
      const { revision, confirm } = publishSchema.parse(payload);
      return repo.locked(page, async (session) => {
        const draft = await session.get();
        if (!draft) throw notFoundError("沒有未發布的草稿");
        assertCurrent(draft, revision);
        const content = rules[page].parsePublish(draft.content);
        if (!confirm && draft.baseRevision !== await session.publicRevision()) {
          throw needsConfirmation("草稿建立後公開內容已經更新，發布會取代較新的公開內容");
        }
        await session.publish(content, { actorId, kind: draft.restored ? "RESTORE" : "UPDATE" });
        await session.delete();
        return { content, publicRevision: await session.publicRevision() };
      });
    },
  };
}
