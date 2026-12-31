import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { ApiException, PUBLISH_PROBLEM_CODES, PublicContentChanged, badRequest, conflict, notFoundError } from "@/lib/errors";
import { integer } from "@/lib/validations/fields";
import { postDraftContentSchema } from "@/lib/validations/post.schema";
import { isReadablePost } from "../domain";
import { POST_CHANGE_LABELS, type PostChangeField } from "../domain/post-change-labels";
import { toPostVersion } from "../domain/post-version";
import { assertPublishableUpdate, authoredFields, changesOf } from "./post-authoring.use-cases";
import type { AdminPostRecord, PostDraftContent, PostDraftRecord, PostDraftRepository } from "./ports";

/** 狀態碼與代稱、媒體衝突的 409 分開，畫面才能分辨處理方式。 */
const staleDraft = () => new ApiException("未發布的變更已被其他人修改、發布或捨棄", 412);
const noDraft = () => notFoundError("沒有未發布的變更");

const revisionNumber = integer.min(0);
/** 公開版本號是 `Post.updatedAt` 的毫秒數；上限為 Date 可表示的範圍。 */
const publicRevisionNumber = revisionNumber.max(8.64e15);
const saveSchema = z.object({ content: postDraftContentSchema, revision: revisionNumber, publicRevision: publicRevisionNumber.optional() });
/** confirm 是使用者同意取代的公開版本號。 */
const publishSchema = z.object({ revision: revisionNumber, confirm: publicRevisionNumber.optional() });
const discardSchema = z.object({ revision: revisionNumber });

/** 呼叫端看過的草稿必須仍是最新的；沒有草稿時修訂號為 0。 */
function assertCurrent(draft: PostDraftRecord | null, revision: number) {
  if ((draft?.revision ?? 0) !== revision) throw staleDraft();
}

/** 首次發布前（含排程）直接儲存在文章上，不使用未發布的變更。 */
function assertPublic(post: AdminPostRecord) {
  if (!isReadablePost(post, { allowDraft: false })) throw conflict("這篇內容目前未公開，請重新載入後直接儲存");
}

/** 公開版本中可編輯的內容；指標有無法讀取的項目時省略，避免覆寫掉原資料。 */
function publicContent(post: AdminPostRecord): PostDraftContent {
  const { slug, title, excerpt, content, coverImage, coverImageAlt, readingTime, allowRawHtml, showRawHtmlToc, type, publishedAt } = post;
  const { industryId, metrics, unreadableMetrics, brandName, brandPublic } = post.caseData;
  return {
    slug, title, excerpt, content, coverImage, coverImageAlt, readingTime, allowRawHtml, showRawHtmlToc, type, publishedAt,
    seoTitle: post.seoTitle, seoDescription: post.seoDescription, ogImage: post.ogImage,
    categoryIds: post.categories.map(({ id }) => id), tagIds: post.tags.map(({ id }) => id),
    industryId, metrics: unreadableMetrics ? undefined : metrics, brandName, brandPublic,
  };
}

/** 內容實際改變的欄位名稱；分類與標籤不計順序，省略的指標代表不變動。 */
function changedFields(before: PostDraftContent, after: PostDraftContent): PostChangeField[] {
  const comparable = (value: PostDraftContent) => ({ ...value, categoryIds: [...value.categoryIds].sort(), tagIds: [...value.tagIds].sort() });
  const [from, to] = [comparable(before), comparable(after)];
  return (Object.keys(POST_CHANGE_LABELS) as PostChangeField[])
    .filter((field) => to[field] !== undefined && !isDeepStrictEqual(from[field], to[field]));
}

/** 公開中的文章與案例的未發布變更（ADR-0012）。 */
export function createPostDraftUseCases({ drafts }: { drafts: PostDraftRepository }) {
  return {
    /** 文章不在公開中時視為沒有變更。 */
    get: (postId: string) => drafts.get(postId),
    /** 預覽用的內容；沒有變更時就是文章目前的內容。只能在確認有預覽權限後呼叫。 */
    preview: (slug: string) => drafts.getPreview(slug),
    listPending: (postIds: string[]) => drafts.listPending(postIds),

    /** 省略的欄位沿用變更中的內容，還沒有變更時沿用公開內容。尚未填完也可儲存，發布時才檢查。 */
    async save(postId: string, payload: unknown, editorId: string | null) {
      const input = saveSchema.parse(payload);
      if (input.content.publishedAt && input.content.publishedAt > new Date()) {
        throw badRequest("排程只用於首次發布；已發布內容的變更會在按下「發布」時立即公開，請將發布時間改為現在或更早");
      }
      return drafts.locked(postId, async (session) => {
        assertPublic(session.post);
        const draft = await session.get();
        assertCurrent(draft, input.revision);
        // 不知道是依哪個公開版本編輯時，發布無從判斷是否會蓋掉較新的內容
        if (!draft && input.publicRevision === undefined) throw badRequest("缺少編輯時的公開版本，請重新載入後再儲存");
        const merged = { ...(draft?.content ?? publicContent(session.post)), ...input.content };
        const fields = authoredFields(merged, session.post.status);
        // 基準取內容來源中最舊的公開版本：以自己的內容取代他人較新的變更時，內容仍是依舊版本編輯的
        const base = Math.min(draft?.basePublicUpdatedAt.getTime() ?? Infinity, input.publicRevision ?? Infinity);
        return session.put({
          content: { ...merged, slug: fields.slug, content: fields.content, showRawHtmlToc: fields.showRawHtmlToc },
          basePublicUpdatedAt: new Date(base),
          editorId,
        });
      });
    },

    async discard(postId: string, payload: unknown) {
      const { revision } = discardSchema.parse(payload);
      await drafts.locked(postId, async (session) => {
        const draft = await session.get();
        assertCurrent(draft, revision);
        if (!draft) throw noDraft();
        await session.delete();
      });
    },

    /** 驗證、保存發布前的版本、更新公開內容、刪除變更，全部在同一交易內。狀態與精選沿用目前的值。 */
    async publish(postId: string, payload: unknown, editorId: string | null) {
      const { revision, confirm } = publishSchema.parse(payload);
      return drafts.locked(postId, async (session) => {
        const { post } = session;
        const draft = await session.get();
        // 先比對修訂號：同時發布的後者看到變更已不存在，回「已變更」
        assertCurrent(draft, revision);
        if (!draft) throw noDraft();
        assertPublic(post);

        const fields = authoredFields({ ...draft.content, featured: post.featured }, post.status);
        assertPublishableUpdate(post.status, fields, post);
        if (!fields.excerpt.trim()) throw new ApiException("請輸入摘要", 400, PUBLISH_PROBLEM_CODES.excerpt);

        const current = post.updatedAt.getTime();
        if (draft.basePublicUpdatedAt.getTime() !== current && confirm !== current) throw new PublicContentChanged(current);

        const { categories, tags } = await session.taxonomy(draft.content);
        const published = { ...draft.content, slug: fields.slug, content: fields.content, categoryIds: categories.active, tagIds: tags.active };
        const updatedAt = await session.publish({
          version: { ...toPostVersion(post), editorId },
          update: { ...fields, categoryIds: categories.active, tagIds: tags.active },
        });
        await session.delete();
        return {
          publicRevision: updatedAt.getTime(),
          scope: draft.content.type,
          changedFields: changedFields(publicContent(post), published),
          skippedCategories: categories.skipped,
          skippedTags: tags.skipped,
          changes: changesOf(post, fields),
        };
      });
    },
  };
}
