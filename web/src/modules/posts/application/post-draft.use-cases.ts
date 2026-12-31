import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { ApiException, POST_NOT_PUBLIC_CODE, PUBLISH_PROBLEM_CODES, PublicContentChanged, badRequest, notFoundError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { integer } from "@/lib/validations/fields";
import { postDraftContentSchema } from "@/lib/validations/post.schema";
import { isReadablePost } from "../domain";
import { POST_CHANGE_LABELS, type PostChangeField } from "../domain/post-change-labels";
import { toPostVersion } from "../domain/post-version";
import { assertPublishableUpdate, authoredFields, changesOf, listActiveTaxonomy, restoredContent } from "./post-authoring.use-cases";
import type {
  AdminPostRecord, BatchResult, CategoryRepository, PostDraftContent, PostDraftRecord, PostDraftRepository, PostDraftSession, PostVersionRepository, TagRepository,
} from "./ports";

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
/** 使用者同意取代的變更；沒有變更時為 0。 */
const restoreSchema = z.object({ draftRevision: revisionNumber });

/** 呼叫端看過的草稿必須仍是最新的；沒有草稿時修訂號為 0。 */
function assertCurrent(draft: PostDraftRecord | null, revision: number) {
  if ((draft?.revision ?? 0) !== revision) throw staleDraft();
}

/** 首次發布前（含排程）直接儲存在文章上，不使用未發布的變更。 */
function assertPublic(post: AdminPostRecord) {
  if (!isReadablePost(post, { allowDraft: false })) {
    throw new ApiException("這篇內容目前未公開，不能儲存或發布變更。請重新載入後直接編輯文章", 409, POST_NOT_PUBLIC_CODE);
  }
}

/** 公開版本中可編輯的內容；指標有無法讀取的項目時省略，避免覆寫掉原資料。 */
function publicContent(post: AdminPostRecord): PostDraftContent {
  const { slug, title, excerpt, content, coverImage, coverImageAlt, readingTime, allowRawHtml, showRawHtmlToc, type, publishedAt } = post;
  const { industryId, metrics, unreadableMetrics, brandName, brandPublic, casePeriod, caseCoverImage, caseCoverImageAlt } = post.caseData;
  return {
    slug, title, excerpt, content, coverImage, coverImageAlt, readingTime, allowRawHtml, showRawHtmlToc, type, publishedAt,
    seoTitle: post.seoTitle, seoDescription: post.seoDescription, ogImage: post.ogImage,
    categoryIds: post.categories.map(({ id }) => id), tagIds: post.tags.map(({ id }) => id),
    industryId, metrics: unreadableMetrics ? undefined : metrics, brandName, brandPublic,
    casePeriod, caseCoverImage, caseCoverImageAlt,
  };
}

/** 內容實際改變的欄位名稱；分類與標籤不計順序，省略的指標代表不變動。 */
function changedFields(before: PostDraftContent, after: PostDraftContent): PostChangeField[] {
  const comparable = (value: PostDraftContent) => ({ ...value, categoryIds: [...value.categoryIds].sort(), tagIds: [...value.tagIds].sort() });
  const [from, to] = [comparable(before), comparable(after)];
  return (Object.keys(POST_CHANGE_LABELS) as PostChangeField[])
    .filter((field) => to[field] !== undefined && !isDeepStrictEqual(from[field], to[field]));
}

/** 併入後的草稿須能在編輯頁再次儲存，因此套用與直接儲存草稿相同的必填條件，不套用發布條件。 */
function assertStorableDraft(fields: ReturnType<typeof authoredFields>, post: AdminPostRecord) {
  const missing = [["標題", fields.title], ["摘要", fields.excerpt], ["內容", fields.content]].filter(([, value]) => !value!.trim());
  if (missing.length) throw badRequest(`尚未填寫${missing.map(([label]) => label).join("、")}`);
  assertPublishableUpdate("DRAFT", fields, post);
}

/** 公開中的內容有未發布的變更時併入文章並保存下架前的版本，其他只改狀態。回傳公開狀態與網址的改變；沒有可下架的內容時為 null。 */
async function withdrawPost({ post, ...session }: PostDraftSession, editorId: string | null) {
  if (post.status !== "PUBLISHED") return null;
  const draft = isReadablePost(post, { allowDraft: false }) ? await session.get() : null;
  if (!draft) {
    await session.unpublish();
    return changesOf(post, { status: "DRAFT", slug: post.slug });
  }
  const fields = authoredFields({ ...draft.content, featured: post.featured }, "DRAFT");
  assertStorableDraft(fields, post);
  const { categoryIds, tagIds } = draft.content;
  await session.publish({
    version: { ...toPostVersion(post), editorId },
    // 已刪除的分類、標籤與產業照樣保留關聯：草稿不公開，復原後才接得回來
    update: { ...fields, industryRule: "any", categoryIds, tagIds },
  });
  await session.delete();
  return changesOf(post, fields);
}

/** 公開中的文章與案例的未發布變更（ADR-0012）。 */
export function createPostDraftUseCases({ drafts, ...deps }: {
  drafts: PostDraftRepository; versions: Pick<PostVersionRepository, "getById">;
  categories: Pick<CategoryRepository, "listActive">; tags: Pick<TagRepository, "listActive">;
}) {
  return {
    /** 已下架的文章若有殘留的變更也會回傳，供後台顯示並捨棄。 */
    get: (postId: string) => drafts.get(postId),
    /** 預覽用的內容；沒有變更時就是文章目前的內容。只能在確認有預覽權限後呼叫。 */
    preview: (slug: string) => drafts.getPreview(slug),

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

    /** 編輯頁的單篇改回草稿；無法併入變更時丟出原因。 */
    withdrawOne: (postId: string, editorId: string | null) => drafts.locked(postId, (session) => withdrawPost(session, editorId)),

    /** 逐篇改回草稿，各自一個交易；無法併入變更的略過並說明原因，不影響其他篇。 */
    async withdraw(postIds: string[], editorId: string | null): Promise<{ count: number; results: BatchResult[] }> {
      const results: BatchResult[] = [];
      for (const id of postIds) {
        try {
          const changed = await drafts.locked(id, (session) => withdrawPost(session, editorId));
          results.push(changed ? { id, ok: true } : { id, ok: false, error: "not-applicable" });
        } catch (error) {
          if (error instanceof ApiException) {
            results.push(error.status === 404
              ? { id, ok: false, error: "not-applicable" }
              : { id, ok: false, error: "blocked", reason: `未發布的變更無法併入草稿：${error.message}。請先到編輯頁修改或捨棄變更` });
            continue;
          }
          // 資料庫錯誤的訊息可能印出寫入內容，只記代碼
          const { code, name } = error as { code?: string; name?: string };
          logger.error("posts.batch_action_failed", { postId: id, action: "draft", code: code ?? name });
          results.push({ id, ok: false, error: "failed" });
        }
      }
      return { count: results.filter(({ ok }) => ok).length, results };
    },

    /** 公開中的文章還原版本：內容成為未發布的變更，公開內容不變。已有變更時須帶上看到的修訂號才取代。 */
    async restoreVersion(postId: string, versionId: string, payload: unknown, editorId: string | null) {
      const { draftRevision } = restoreSchema.parse(payload);
      const version = await deps.versions.getById({ postId, versionId });
      if (!version) throw notFoundError("版本不存在");
      const active = await listActiveTaxonomy(deps);
      return drafts.locked(postId, async (session) => {
        const { post } = session;
        assertPublic(post);
        const draft = await session.get();
        assertCurrent(draft, draftRevision);
        const { update, ...report } = restoredContent(version, post, active);
        const current = publicContent(post);
        // 先刪除再建立：省略的欄位以公開內容為準，不留下被取代的變更
        if (draft) await session.delete();
        await session.put({
          content: {
            ...current,
            ...update,
            industryId: update.industryId === undefined ? current.industryId : update.industryId,
            brandName: update.brandName === undefined ? current.brandName : update.brandName,
            brandPublic: update.brandPublic ?? current.brandPublic,
            metrics: update.metrics ?? current.metrics,
            casePeriod: update.casePeriod === undefined ? current.casePeriod : update.casePeriod,
            caseCoverImage: update.caseCoverImage === undefined ? current.caseCoverImage : update.caseCoverImage,
            caseCoverImageAlt: update.caseCoverImageAlt === undefined ? current.caseCoverImageAlt : update.caseCoverImageAlt,
            coverImageAlt: update.coverImageAlt ?? null,
            categoryIds: update.categoryIds ?? current.categoryIds,
            tagIds: update.tagIds ?? current.tagIds,
          },
          basePublicUpdatedAt: post.updatedAt,
          editorId,
        });
        return report;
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
        const { updatedAt, publishedAt } = await session.publish({
          version: { ...toPostVersion(post), editorId },
          update: { ...fields, categoryIds: categories.active, tagIds: tags.active },
        });
        await session.delete();
        const published = { ...draft.content, slug: fields.slug, content: fields.content, publishedAt, categoryIds: categories.active, tagIds: tags.active };
        return {
          publicRevision: updatedAt.getTime(),
          publishedAt,
          scope: draft.content.type,
          changedFields: changedFields(publicContent(post), published),
          skippedCategories: categories.skipped,
          skippedTags: tags.skipped,
          changes: changesOf(post, { ...fields, publishedAt }),
        };
      });
    },
  };
}
