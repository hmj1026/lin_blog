import { siteFilePath } from "@/lib/media/site-file";
import { toolName } from "@/modules/tools/client";
import type { DraftPage } from "@/modules/page-drafts/client";
import { HOME_SECTION_LABELS, placementLabel } from "@/modules/site-appearance/client";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { lockMediaReferencesExclusive } from "@/lib/media-reference-lock";
import { isRecord } from "@/lib/validations/fields";
import type { MediaReference, MediaReferenceRepository } from "../../application/ports";

const SETTING_IMAGES = [
  ["authorAvatar", "作者頭像"], ["brandLogo", "品牌標誌"], ["heroImage", "站點 Hero 圖片"], ["aboutPortrait", "關於我人物圖片"],
] as const;

const PAGE_NAMES: Record<DraftPage, string> = { homepage: "首頁", about: "關於我", collaboration: "合作邀約", services: "服務項目" };

/** Prisma 交易在可序列化隔離下遇到寫入衝突時回傳的錯誤碼。 */
const SERIALIZATION_FAILURE = "P2034";

/** 首頁區塊圖片與精選的專用封面；儲存內容未經驗證，逐層確認型別。 */
function homepageReferences(sections: unknown, src: string): MediaReference[] {
  if (!Array.isArray(sections)) return [];
  const reference = (label: string): MediaReference =>
    ({ resourceType: "site-appearance", resourceId: "default", field: "homeSections", certainty: "exact", label });

  return sections.filter(isRecord).flatMap(({ key, image, coverOverrides }) => {
    const found: MediaReference[] = [];
    if (image === src) {
      const name = typeof key === "string" && Object.hasOwn(HOME_SECTION_LABELS, key)
        ? HOME_SECTION_LABELS[key as keyof typeof HOME_SECTION_LABELS] : "未知區塊";
      found.push(reference(`首頁區塊圖片：${name}`));
    }
    if (Array.isArray(coverOverrides) && coverOverrides.some((cover) => isRecord(cover) && cover.image === src)) {
      found.push(reference("首頁精選專用封面"));
    }
    return found;
  });
}

/** 草稿中只有版面圖片引用這個媒體。 */
function onlyPlacements(content: unknown, uploadId: string) {
  if (!isRecord(content)) return false;
  const rest = { ...content, placements: undefined };
  return !JSON.stringify(rest).includes(uploadId);
}

/** 版面圖片；儲存內容未經驗證，逐層確認型別。 */
function placementReferences(placements: unknown, src: string): MediaReference[] {
  if (!isRecord(placements)) return [];
  return Object.entries(placements).filter(([, value]) => isRecord(value) && value.image === src)
    .map(([key]): MediaReference => ({
      resourceType: "site-appearance", resourceId: "default", field: "placements", certainty: "exact",
      label: `版面圖片：${placementLabel(key)}`,
    }));
}

/** 內文把它當手機版圖片時，在引用說明上標示；草稿的內容是 JSON 字串，引號經過跳脫。 */
function mobileNote(content: string, src: string) {
  return new RegExp(`data-mobile-src=\\\\?"${src}\\\\?"`).test(content) ? "（手機版圖片）" : "";
}

/** 工具或其未發布變更引用圖片的位置：分享圖與圖文說明內文。 */
function toolReferences({ type, id, content, name, uploadId }: {
  type: "tool" | "tool-draft"; id: string; content: unknown; name: string; uploadId: string;
}): MediaReference[] {
  if (!isRecord(content)) return [];
  const src = `/api/files/${uploadId}`;
  const owner = type === "tool" ? "工具" : "工具未發布的變更";
  const base = { resourceType: type, resourceId: id };
  const found: MediaReference[] = [];
  if (content.ogImage === src) {
    found.push({ ...base, field: "ogImage", certainty: "exact", label: `${owner}分享圖片：${name}` });
  }
  if (siteFilePath(content.url) === src) {
    found.push({ ...base, field: "url", certainty: "exact", label: `${owner}下載連結：${name}` });
  }
  const html = typeof content.html === "string" ? content.html : "";
  if (html.includes(src)) {
    found.push({ ...base, field: "content", certainty: "exact", label: `${owner}內文：${name}${mobileNote(html, src)}` });
  } else if (html.includes(uploadId)) {
    found.push({ ...base, field: "content", certainty: "manual-review", label: `${owner}內文可能引用：${name}（需人工檢查）` });
  }
  return found;
}

/**
 * 收集某上傳在文章結構化欄位、內容與站點 Hero 的引用。
 *
 * 刻意「不」以 deletedAt 過濾文章：已移入垃圾桶的文章仍可被還原，
 * 若其封面／OG／內容引用此媒體，刪除媒體會讓還原後的 URL 失效，
 * 故垃圾桶文章的引用同樣視為有效引用。
 */
async function collectReferences(
  client: Prisma.TransactionClient,
  uploadId: string
): Promise<MediaReference[]> {
  const src = `/api/files/${uploadId}`;
  const [posts, settings, appearance, pages, drafts, postDrafts, tools, toolDrafts, versions] = await Promise.all([
    // 含已刪除：垃圾桶文章復原後仍需要原媒體引用，不可誤刪仍在引用中的媒體
    client.post.findMany({
      where: {
        OR: [{ coverImage: src }, { caseCoverImage: src }, { ogImage: src }, { content: { contains: uploadId } }],
      },
      select: { id: true, title: true, coverImage: true, caseCoverImage: true, ogImage: true, content: true, allowRawHtml: true },
    }),
    client.siteSetting.findMany({
      where: { OR: [{ heroImage: src }, { authorAvatar: src }, { brandLogo: src }, { aboutPortrait: src }, { aboutContent: { contains: uploadId } }] },
      select: { key: true, heroImage: true, authorAvatar: true, brandLogo: true, aboutPortrait: true, aboutContent: true },
    }),
    client.siteAppearance.findUnique({ where: { key: "default" }, select: { homeSections: true, placements: true } }),
    client.sitePage.findMany({
      where: { OR: [{ ogImage: src }, { content: { contains: uploadId } }] },
      select: { key: true, content: true, ogImage: true },
    }),
    client.pageDraft.findMany({ select: { page: true, content: true } }),
    client.postDraft.findMany({
      where: { OR: [{ coverImage: src }, { caseCoverImage: src }, { ogImage: src }, { content: { contains: uploadId } }] },
      select: { postId: true, coverImage: true, caseCoverImage: true, ogImage: true, content: true, post: { select: { title: true } } },
    }),
    // 工具箱沒有垃圾桶／復原介面，已刪除工具不應阻擋媒體刪除
    client.tool.findMany({ where: { deletedAt: null }, select: { id: true, content: true } }),
    client.toolDraft.findMany({ where: { tool: { deletedAt: null } }, select: { toolId: true, content: true, tool: { select: { content: true } } } }),
    // 還原版本會重新使用當時的案例封面
    client.postVersion.findMany({
      where: { snapshot: { path: ["caseCoverImage"], equals: src } },
      distinct: ["postId"],
      select: { postId: true, post: { select: { title: true } } },
    }),
  ]);

  const references: MediaReference[] = [];
  for (const post of posts) {
    if (post.coverImage === src) {
      references.push({ resourceType: "post", resourceId: post.id, field: "coverImage", certainty: "exact", label: `文章封面：${post.title}` });
    }
    if (post.caseCoverImage === src) {
      references.push({ resourceType: "post", resourceId: post.id, field: "caseCoverImage", certainty: "exact", label: `案例封面：${post.title}` });
    }
    if (post.ogImage === src) {
      references.push({ resourceType: "post", resourceId: post.id, field: "ogImage", certainty: "exact", label: `文章分享圖片：${post.title}` });
    }
    if (post.content.includes(uploadId)) {
      const exact = post.content.includes(src);
      references.push({
        resourceType: "post",
        resourceId: post.id,
        field: "content",
        certainty: exact ? "exact" : "manual-review",
        label: exact
          ? `文章內文：${post.title}${mobileNote(post.content, src)}`
          : `${post.allowRawHtml ? "Raw HTML" : "文章內文"} 可能引用：${post.title}（需人工檢查）`,
      });
    }
  }
  for (const setting of settings) {
    for (const [field, label] of SETTING_IMAGES) {
      if (setting[field] === src) {
        references.push({ resourceType: "site-setting", resourceId: setting.key, field, certainty: "exact", label });
      }
    }
    if (setting.aboutContent?.includes(uploadId)) {
      const exact = setting.aboutContent.includes(src);
      references.push({
        resourceType: "site-setting",
        resourceId: setting.key,
        field: "aboutContent",
        certainty: exact ? "exact" : "manual-review",
        label: exact ? `關於頁面內容${mobileNote(setting.aboutContent, src)}` :"關於頁面內容可能引用（需人工檢查）",
      });
    }
  }
  for (const page of pages) {
    const name = PAGE_NAMES[page.key as DraftPage];
    if (page.ogImage === src) {
      references.push({ resourceType: "site-page", resourceId: page.key, field: "ogImage", certainty: "exact", label: `${name}分享圖片` });
    }
    if (!page.content?.includes(uploadId)) continue;
    const exact = page.content.includes(src);
    references.push({
      resourceType: "site-page",
      resourceId: page.key,
      field: "content",
      certainty: exact ? "exact" : "manual-review",
      label: exact ? `${name}內容${mobileNote(page.content, src)}` : `${name}內容可能引用（需人工檢查）`,
    });
  }
  references.push(...homepageReferences(appearance?.homeSections, src), ...placementReferences(appearance?.placements, src));
  // 草稿發布後就會公開，引用的媒體同樣要保護；每頁最多一筆，直接檢查整份內容
  for (const draft of drafts) {
    const content = JSON.stringify(draft.content);
    if (!content.includes(uploadId)) continue;
    const exact = content.includes(src);
    const name = `${PAGE_NAMES[draft.page as DraftPage]}草稿`;
    references.push({
      // 只有版面圖片用到時，刪除提示連到版面圖片頁籤
      resourceType: "page-draft", resourceId: draft.page, field: onlyPlacements(draft.content, uploadId) ? "placements" : "draftContent",
      certainty: exact ? "exact" : "manual-review",
      label: exact ? `${name}內容${mobileNote(content, src)}` : `${name}內容可能引用（需人工檢查）`,
    });
  }
  // 以公開中的標題指出文章，變更中的標題尚未公開
  for (const { postId, coverImage, caseCoverImage, ogImage, content, post } of postDrafts) {
    const reference = (field: "coverImage" | "caseCoverImage" | "ogImage" | "content", certainty: MediaReference["certainty"], label: string) =>
      references.push({ resourceType: "post-draft", resourceId: postId, field, certainty, label });
    if (coverImage === src) reference("coverImage", "exact", `未發布的變更封面：${post.title}`);
    if (caseCoverImage === src) reference("caseCoverImage", "exact", `未發布的變更案例封面：${post.title}`);
    if (ogImage === src) reference("ogImage", "exact", `未發布的變更分享圖片：${post.title}`);
    if (content.includes(src)) reference("content", "exact", `未發布的變更內文：${post.title}${mobileNote(content, src)}`);
    else if (content.includes(uploadId)) reference("content", "manual-review", `未發布的變更內文可能引用：${post.title}（需人工檢查）`);
  }
  for (const tool of tools) {
    references.push(...toolReferences({ type: "tool", id: tool.id, content: tool.content, name: toolName(tool.content), uploadId }));
  }
  for (const { toolId, content, tool } of toolDrafts) {
    // 草稿內容含代稱與類型，實際欄位在下一層
    const inner = isRecord(content) ? content.content : null;
    references.push(...toolReferences({ type: "tool-draft", id: toolId, content: inner, name: toolName(inner ?? tool.content), uploadId }));
  }
  for (const { postId, post } of versions) {
    references.push({ resourceType: "post-version", resourceId: postId, field: "caseCoverImage", certainty: "exact", label: `變更紀錄的案例封面：${post.title}` });
  }
  return references;
}

/** 查詢精確欄位、文章內容與需人工確認的 Raw HTML 媒體候選。 */
export const mediaReferenceRepositoryPrisma: MediaReferenceRepository = {
  listStructuredReferences(uploadId) {
    return prisma.$transaction((tx) => collectReferences(tx, uploadId));
  },

  async softDeleteUploadIfUnreferenced(uploadId) {
    // 於同一交易內重新確認引用後才軟刪除，關閉「確認無引用後、刪除前另一管理員新增引用」的競態。
    // 互斥由 advisory lock 提供：所有引用寫入方都先取共享鎖。隔離層級須為 ReadCommitted，
    // 取得排他鎖之後的查詢才看得到等鎖期間提交的引用；Serializable 的快照在等鎖前就已建立。
    // 新增引用寫入方時必須取共享鎖（lib/media-reference-lock）。
    try {
      return await prisma.$transaction(
        async (tx) => {
          await lockMediaReferencesExclusive(tx);
          const references = await collectReferences(tx, uploadId);
          // 僅高確定性 exact 引用（作用中封面/OG/Hero、內文含完整 URL）硬阻擋；
          // 低確定性 manual-review 候選由 UI 覆寫路徑確認後放行，不在交易層阻擋。
          const blocking = references.filter((reference) => reference.certainty === "exact");
          if (blocking.length > 0) return { ok: false as const, reason: "referenced" as const, references: blocking };
          // 同時的另一次刪除可能剛完成；只有實際改到資料的一方算成功，避免重複稽核
          const { count } = await tx.upload.updateMany({ where: { id: uploadId, deletedAt: null }, data: { deletedAt: new Date() } });
          return count === 0 ? { ok: false as const, reason: "conflict" as const } : { ok: true as const };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === SERIALIZATION_FAILURE) {
        // 並行寫入衝突：保守起見不刪除，回報為 conflict 讓呼叫端提示重試（而非誤稱仍被引用）。
        return { ok: false as const, reason: "conflict" as const };
      }
      throw error;
    }
  },
};
