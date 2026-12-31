import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { lockMediaReferencesExclusive } from "@/lib/media-reference-lock";
import { mediaReferenceRepositoryPrisma as media } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";
import { pageDraftUseCases } from "@/modules/page-drafts";
import { SINGLETON_ID, revisionsUseCases } from "@/modules/revisions";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { createTestPrismaClient, truncateAll, waitUntilBlocked } from "./helpers/db";

const prisma = createTestPrismaClient();

const base = { aboutTitle: "關於", aboutContent: "<p>內容</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false };
const intro = { aboutExcerpt: "第一行\n第二行", aboutPortrait: "/images/me.png", aboutPortraitAlt: "站長的照片" };
const blank = { aboutExcerpt: null, aboutPortrait: null, aboutPortraitAlt: null };

const current = () => siteSettingsUseCases.getDefault();
const draft = () => pageDraftUseCases.get("about");
const save = async (content: object) =>
  pageDraftUseCases.save("about", { content, revision: (await draft())?.revision ?? 0 }, "actor");
const publish = async () => pageDraftUseCases.publish("about", { revision: (await draft())!.revision }, "actor");
const revisions = () => revisionsUseCases.listRevisions("about", SINGLETON_ID);

/** 上傳一張圖並回傳識別碼與引用它的內容。 */
async function uploadPortrait() {
  const { id } = await prisma.upload.create({ data: { originalName: "a.png", storageKey: "a.png", mimeType: "image/png", size: 1 } });
  return { id, content: { ...base, ...intro, aboutPortrait: `/api/files/${id}` } };
}

describe("關於我摘要與人物圖片（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("預設為空白；草稿發布後才公開，並記入變更紀錄", async () => {
    expect(await siteSettingsUseCases.getOrCreateDefault()).toMatchObject(blank);
    await siteSettingsUseCases.updateAboutContent(base);
    await save({ ...base, ...intro });
    expect(await current()).toMatchObject(blank);

    const { changedFields } = await publish();

    expect(changedFields.sort()).toEqual(Object.keys(intro).sort());
    expect(await current()).toMatchObject(intro);
    const [newest] = await revisions();
    expect((await revisionsUseCases.describeRevision("about", SINGLETON_ID, newest.id)).changes).toEqual([
      { label: "摘要", revision: "（空白）", current: intro.aboutExcerpt },
      { label: "人物圖片", revision: "（空白）", current: intro.aboutPortrait },
      { label: "人物圖片替代文字", revision: "（空白）", current: intro.aboutPortraitAlt },
    ]);

    await revisionsUseCases.restoreRevision("about", SINGLETON_ID, newest.id, { actorId: "actor" });
    await publish();
    expect(await current()).toMatchObject(blank);
  });

  it("圖片沒有替代文字時可存草稿，發布時拒絕並指出欄位", async () => {
    await save({ ...base, ...intro, aboutPortraitAlt: " " });
    await expect(publish()).rejects.toMatchObject({ status: 400, message: expect.stringContaining("人物圖片替代文字") });
    expect((await current())?.aboutPortrait ?? null).toBeNull();
    expect((await draft())!.content).toMatchObject({ aboutPortrait: intro.aboutPortrait, aboutPortraitAlt: null });
  });

  it("沒有新欄位的舊草稿可讀取與發布，保留目前公開的值", async () => {
    await siteSettingsUseCases.updateAboutContent({ ...base, ...intro });
    // 模擬前一版存下的草稿
    const content = { ...base, aboutContent: "<p>舊草稿</p>" };
    await prisma.pageDraft.create({ data: { page: "about", baseRevision: await pageDraftUseCases.publicRevision("about"), content } });
    expect((await draft())!.content).toEqual(content);

    expect((await publish()).changedFields).toEqual(["aboutContent"]);
    expect(await current()).toMatchObject({ aboutContent: "<p>舊草稿</p>", ...intro });
  });

  it.each([false, true])("清理規則更新前存下、含連結的草稿仍可發布（原始 HTML：%s）", async (aboutAllowRawHtml) => {
    const aboutContent = '<p><a target="_blank" rel="noopener noreferrer" href="https://example.com/a">連結</a></p>';
    const content = { ...base, aboutContent, aboutAllowRawHtml };
    await siteSettingsUseCases.updateAboutContent(base);
    await prisma.pageDraft.create({ data: { page: "about", baseRevision: await pageDraftUseCases.publicRevision("about"), content } });

    await publish();
    expect(await current()).toMatchObject({ aboutContent, aboutAllowRawHtml });
  });

  it("還原沒有這三個欄位的舊紀錄後再編輯並發布，公開的摘要與圖片不遺失", async () => {
    await siteSettingsUseCases.updateAboutContent({ ...base, ...intro });
    const { id } = await prisma.contentRevision.create({
      data: { resourceType: "about", resourceId: SINGLETON_ID, kind: "UPDATE", snapshot: { ...base, aboutTitle: "很久以前" } },
    });
    await revisionsUseCases.restoreRevision("about", SINGLETON_ID, id, { actorId: "actor" });
    const restored = (await draft())!.content as object;
    expect(restored).toMatchObject({ aboutTitle: "很久以前", ...intro });

    await save({ ...restored, aboutContent: "<p>還原後再改</p>" });
    await publish();
    expect(await current()).toMatchObject({ aboutTitle: "很久以前", aboutContent: "<p>還原後再改</p>", ...intro });
  });

  it("草稿與公開內容引用的人物圖片都不可刪除，移除後可以", async () => {
    const { id, content } = await uploadPortrait();
    await save(content);
    expect(await media.softDeleteUploadIfUnreferenced(id)).toMatchObject({ references: [{ label: "關於我草稿內容" }] });
    await publish();
    expect(await media.softDeleteUploadIfUnreferenced(id)).toMatchObject({ references: [{ field: "aboutPortrait", label: "關於我人物圖片" }] });
    await save({ ...base, ...blank });
    await publish();
    expect(await media.softDeleteUploadIfUnreferenced(id)).toEqual({ ok: true });
  });

  it.each([
    ["發布草稿", async (content: object) => { await save(content); return publish; }],
    ["直接儲存", async (content: object) => () => siteSettingsUseCases.updateAboutContent(content)],
  ])("%s等待期間人物圖片被刪除時拒絕，公開內容不變", async (_name, prepare) => {
    const { id, content } = await uploadPortrait();
    const write = await prepare(content);
    let attempt: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await prisma.$transaction(async (tx) => {
      await lockMediaReferencesExclusive(tx);
      attempt = Promise.allSettled([write()]);
      await waitUntilBlocked(tx);
      await tx.upload.update({ where: { id }, data: { deletedAt: new Date() } });
    });
    expect((await attempt!)[0]).toMatchObject({ status: "rejected", reason: { status: 409, code: "MEDIA_DELETED" } });
    expect((await current())?.aboutPortrait ?? null).toBeNull();
  });
});
