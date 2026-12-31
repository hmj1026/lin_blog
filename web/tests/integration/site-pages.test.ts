import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { lockMediaReferencesExclusive } from "@/lib/media-reference-lock";
import { mediaReferenceRepositoryPrisma as media } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";
import { pageDraftUseCases } from "@/modules/page-drafts";
import { SINGLETON_ID, revisionsUseCases } from "@/modules/revisions";
import { sitePagesUseCases } from "@/modules/site-pages";
import { createTestPrismaClient, truncateAll, waitUntilBlocked } from "./helpers/db";

const prisma = createTestPrismaClient();
const PAGE = "collaboration";
const page = { title: "提案", content: "<p>內容</p>", allowRawHtml: false, showRawHtmlToc: false, seoTitle: null, seoDescription: null, published: true };
const EMPTY = { ...page, title: null, content: null, published: false };

const current = () => sitePagesUseCases.getCollaboration();
const draft = () => pageDraftUseCases.get(PAGE);
const save = (content: object, revision = 0) => pageDraftUseCases.save(PAGE, { content, revision }, "actor");
const publish = (revision: number) => pageDraftUseCases.publish(PAGE, { revision }, "actor");
const history = () => revisionsUseCases.listRevisions(PAGE, SINGLETON_ID);
const upload = () => prisma.upload.create({ data: { originalName: "圖.png", storageKey: "a.png", mimeType: "image/png", size: 1 } });

describe("合作邀約（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("預設未公開；儲存草稿不改變公開內容也不產生版本，發布後才生效", async () => {
    expect(await current()).toEqual(EMPTY);
    const { revision } = await save(page);
    expect(await current()).toEqual(EMPTY);
    expect(await history()).toHaveLength(0);

    expect(await publish(revision)).toMatchObject({ changedFields: ["title", "content", "published"] });
    expect(await current()).toEqual(page);
    expect(await draft()).toBeNull();
    const [row] = await history();
    expect((await revisionsUseCases.getRevision(PAGE, SINGLETON_ID, row.id))?.snapshot).toEqual(EMPTY);
  });

  it("草稿儲存時消毒；超過長度或結構不符時拒絕", async () => {
    await save({ ...page, content: "<p>好</p><script>alert(1)</script>", allowRawHtml: true });
    expect((await draft())?.content).toMatchObject({ content: "<p>好</p>" });
    const { revision } = (await draft())!;
    await expect(save({ ...page, title: "字".repeat(201) }, revision)).rejects.toMatchObject({ status: 400 });
    await expect(save({ ...page, published: "yes" }, revision)).rejects.toThrow();
  });

  it("再次清理的結果與已預覽的草稿不同時拒絕發布，公開內容不變", async () => {
    // 模擬清理規則更新前存下的草稿
    const content = { ...page, content: '<p onclick="x()">舊</p>' };
    const { revision } = await prisma.pageDraft.create({ data: { page: PAGE, baseRevision: 0, content } });
    await expect(publish(revision)).rejects.toMatchObject({ status: 400, message: expect.stringContaining("重新儲存並預覽") });
    expect(await current()).toEqual(EMPTY);
    expect(await draft()).toMatchObject({ content });
  });

  it("兩個同時的發布只有一個成功，只留下一筆版本", async () => {
    const { revision } = await save(page);
    let attempts: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('page-draft:collaboration', 0))`;
      attempts = Promise.allSettled([publish(revision), publish(revision)]);
      await waitUntilBlocked(tx, 2);
    });
    const results = await attempts!;
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(results.find(({ status }) => status === "rejected")).toMatchObject({ reason: { status: 412 } });
    expect(await history()).toHaveLength(1);
  });

  it("發布等待期間圖片被刪除時拒絕，公開內容與草稿不變", async () => {
    const { id } = await upload();
    const { revision } = await save({ ...page, content: `<img src="/api/files/${id}">` });
    let attempt: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await prisma.$transaction(async (tx) => {
      await lockMediaReferencesExclusive(tx);
      attempt = Promise.allSettled([publish(revision)]);
      await waitUntilBlocked(tx);
      await tx.upload.update({ where: { id }, data: { deletedAt: new Date() } });
    });
    expect((await attempt!)[0]).toMatchObject({ status: "rejected", reason: { status: 409, code: "MEDIA_DELETED" } });
    expect(await current()).toEqual(EMPTY);
    expect(await draft()).not.toBeNull();
  });

  it("草稿與公開內容引用的媒體都不可刪除", async () => {
    const { id } = await upload();
    const { revision } = await save({ ...page, content: `<img src="/api/files/${id}">` });
    expect(await media.softDeleteUploadIfUnreferenced(id)).toMatchObject({ references: [{ resourceType: "page-draft", label: "合作邀約草稿內容" }] });
    await publish(revision);
    expect(await media.softDeleteUploadIfUnreferenced(id)).toMatchObject({ references: [{ resourceType: "site-page", field: "content" }] });
    await publish((await save({ ...page, content: "" })).revision);
    expect(await media.softDeleteUploadIfUnreferenced(id)).toEqual({ ok: true });
  });

  describe("直接儲存", () => {
    const direct = (content: object) => pageDraftUseCases.publishDirect(PAGE, content, "actor");

    it("沒有草稿時立即公開並留下版本，不產生草稿", async () => {
      expect(await direct({ ...page, content: "<p>內容</p><script>alert(1)</script>" })).toEqual({ changedFields: ["title", "content", "published"] });
      expect(await current()).toEqual(page);
      expect(await history()).toHaveLength(1);
      expect(await draft()).toBeNull();
    });

    it("已有未發布的草稿時拒絕，草稿與公開內容都不變", async () => {
      const saved = await save(page);
      await expect(direct({ ...page, title: "繞過" })).rejects.toMatchObject({ status: 409 });
      expect(await current()).toEqual(EMPTY);
      expect(await draft()).toMatchObject({ revision: saved.revision, content: page });
    });

    it("等待期間他人存了草稿時也拒絕", async () => {
      let attempt: Promise<PromiseSettledResult<unknown>[]> | undefined;
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('page-draft:collaboration', 0))`;
        attempt = Promise.allSettled([direct(page)]);
        await waitUntilBlocked(tx);
        await tx.pageDraft.create({ data: { page: PAGE, baseRevision: 0, content: page } });
      });
      expect((await attempt!)[0]).toMatchObject({ status: "rejected", reason: { status: 409 } });
      expect(await current()).toEqual(EMPTY);
    });
  });
});
