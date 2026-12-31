import { z } from "zod";
import { ApiException, PublicContentChanged, conflict, notFoundError } from "@/lib/errors";
import { integer } from "@/lib/validations/fields";
import type { DraftPage } from "../domain";
import type { DraftContentRules, DraftRecord, PageDraftRepository } from "./ports";

/** 狀態碼與媒體衝突的 409 分開，畫面才能分辨處理方式。 */
const staleDraft = () => new ApiException("草稿已被其他人修改、發布或捨棄", 412);
const needsConfirmation = (message: string) => new ApiException(message, 428);
const noDraft = () => notFoundError("沒有未發布的草稿");

const revisionNumber = integer.min(0);
const saveSchema = z.object({ content: z.unknown(), revision: revisionNumber, publicRevision: revisionNumber.optional() });
/** confirm 是使用者同意取代的公開版本號。 */
const publishSchema = z.object({ revision: revisionNumber, confirm: revisionNumber.optional() });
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
        const draft = await session.get();
        assertCurrent(draft, revision);
        if (!draft) throw noDraft();
        await session.delete();
      });
    },

    /** 把舊版本放進草稿。revision 是使用者看到的草稿修訂號；已有草稿時須同意取代。 */
    async restore(page: DraftPage, content: unknown, { revision, replace, editorId }: {
      revision: number; replace: boolean; editorId: string | null;
    }) {
      const parsed = rules[page].parseDraft(content);
      return repo.locked(page, async (session) => {
        const draft = await session.get();
        assertCurrent(draft, revision);
        if (draft && !replace) throw needsConfirmation("現有的未發布草稿會被取代，請確認後再還原");
        return session.put({ content: parsed, baseRevision: await session.publicRevision(), restored: true, editorId });
      });
    },

    /** 驗證、保留發布前內容、寫入公開資料、刪除草稿，全部在同一交易內。回傳改變的欄位。 */
    async publish(page: DraftPage, payload: unknown, actorId: string | null) {
      const { revision, confirm } = publishSchema.parse(payload);
      return repo.locked(page, async (session) => {
        const draft = await session.get();
        // 先比對修訂號：同時發布的後者看到草稿已不存在，回「已變更」
        assertCurrent(draft, revision);
        if (!draft) throw noDraft();
        const content = rules[page].parsePublish(draft.content);
        const current = await session.publicRevision();
        if (draft.baseRevision !== current && confirm !== current) throw new PublicContentChanged(current);
        const changedFields = await session.publish(content, { actorId, kind: draft.restored ? "RESTORE" : "UPDATE" });
        await session.delete();
        return { changedFields, publicRevision: await session.publicRevision() };
      });
    },

    /** 不經草稿直接更新公開內容；已有草稿時拒絕，避免略過尚未發布的修改。回傳改變的欄位。 */
    async publishDirect(page: DraftPage, payload: unknown, actorId: string | null) {
      const content = rules[page].parsePublish(rules[page].parseDraft(payload));
      return repo.locked(page, async (session) => {
        if (await session.get()) throw conflict("已有未發布的草稿，請先發布或捨棄草稿再儲存");
        return { changedFields: await session.publish(content, { actorId, kind: "UPDATE" }) };
      });
    },
  };
}
