import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getEditorialHome, getPublishedPages } from "@/lib/server/storefront";
import { toRenderableHomepage } from "@/modules/site-appearance/client";
import { mediaReferenceRepositoryPrisma } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";
import { pageDraftUseCases } from "@/modules/page-drafts";
import { postsUseCases } from "@/modules/posts";
import { SINGLETON_ID, revisionsUseCases, type RevisionResource } from "@/modules/revisions";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { DEFAULT_HOMEPAGE, type Homepage } from "@/modules/site-appearance/domain/homepage";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { createTestPrismaClient, truncateAll, waitUntilBlocked } from "./helpers/db";

const prisma = createTestPrismaClient();

const titled = (title: string): Homepage => {
  const homepage = structuredClone(DEFAULT_HOMEPAGE);
  homepage.sections[0].title = title;
  return homepage;
};
const about = (aboutContent: string) => ({ aboutTitle: "關於", aboutContent, aboutAllowRawHtml: false, aboutShowRawHtmlToc: false });
const history = (resource: RevisionResource) => revisionsUseCases.listRevisions(resource, SINGLETON_ID);
const save = (content: object, revision = 0) => pageDraftUseCases.save("homepage", { content, revision }, "actor");

describe("頁面草稿（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("儲存草稿不改變公開資料，也不產生版本", async () => {
    await siteSettingsUseCases.updateAboutContent(about("<p>公開</p>"));
    await save(titled("草稿標題"));
    await pageDraftUseCases.save("about", { content: about("<p>草稿</p>"), revision: 0 }, "actor");

    expect(await siteAppearanceUseCases.getHomepage()).toEqual(DEFAULT_HOMEPAGE);
    expect(await siteSettingsUseCases.getDefault()).toMatchObject({ aboutContent: "<p>公開</p>" });
    expect(await history("homepage")).toHaveLength(0);
    expect(await history("about")).toHaveLength(0);
    expect((await pageDraftUseCases.get("homepage"))?.content).toEqual(titled("草稿標題"));
  });

  it("保存最後編輯者的名稱", async () => {
    const role = await prisma.role.create({ data: { key: "editor", name: "編輯" } });
    const user = await prisma.user.create({ data: { email: "e@example.com", name: "小編", password: "x", roleId: role.id } });
    await pageDraftUseCases.save("homepage", { content: titled("甲"), revision: 0 }, user.id);
    expect(await pageDraftUseCases.get("homepage")).toMatchObject({ editorName: "小編" });
  });

  it("過期的修訂號不覆蓋內容，捨棄後重建也不會與舊修訂號相同", async () => {
    const first = await save(titled("甲"));
    const second = await save(titled("乙"), first.revision);
    await expect(save(titled("丙"), first.revision)).rejects.toMatchObject({ status: 412 });
    await expect(save(titled("丙"), 0)).rejects.toMatchObject({ status: 412 });
    expect((await pageDraftUseCases.get("homepage"))?.content).toEqual(titled("乙"));

    await expect(pageDraftUseCases.discard("homepage", { revision: first.revision })).rejects.toMatchObject({ status: 412 });
    await pageDraftUseCases.discard("homepage", { revision: second.revision });
    expect(await pageDraftUseCases.get("homepage")).toBeNull();
    await expect(save(titled("丙"), second.revision)).rejects.toMatchObject({ status: 412 });
    expect((await save(titled("丙"))).revision).toBeGreaterThan(second.revision);
  });

  it.each([0, 1])("兩個同時的儲存只有一個成功（已有草稿：%s）", async (existing) => {
    const revision = existing ? (await save(titled("原本"))).revision : 0;
    let attempts: Promise<PromiseSettledResult<unknown>[]> | undefined;
    // 先占住草稿鎖，確認兩個儲存都已走到鎖前才放行
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('page-draft:homepage', 0))`;
      attempts = Promise.allSettled([save(titled("甲"), revision), save(titled("乙"), revision)]);
      await waitUntilBlocked(tx, 2);
    });
    const results = await attempts!;
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(results.find(({ status }) => status === "rejected")).toMatchObject({ reason: { status: 412 } });
  });

  it("尚未填完可以儲存；結構不符則拒絕", async () => {
    const unfinished = titled("甲");
    unfinished.sections[0].links = [{ label: "", href: "htt" }];
    unfinished.navItems[0].label = "";
    await save(unfinished);
    expect((await pageDraftUseCases.get("homepage"))?.content).toEqual(unfinished);

    await expect(pageDraftUseCases.save("about", { content: { aboutTitle: 1 }, revision: 0 }, "actor")).rejects.toThrow();
    await expect(save({ sections: [], navItems: [] })).rejects.toThrow();
  });

  it("原始 HTML 草稿儲存時就移除指令碼", async () => {
    const content = { ...about('<p class="a">好</p><script>alert(1)</script>'), aboutAllowRawHtml: true };
    await pageDraftUseCases.save("about", { content, revision: 0 }, "actor");
    expect((await pageDraftUseCases.get("about"))?.content).toMatchObject({ aboutContent: '<p class="a">好</p>' });
  });

  it("發布驗證失敗時指出欄位，公開內容與草稿都不變", async () => {
    const unfinished = titled("甲");
    unfinished.sections[0].links = [{ label: "", href: "/blog" }];
    unfinished.navItems[0].label = " ";
    const { revision } = await save(unfinished);

    await expect(pageDraftUseCases.publish("homepage", { revision }, "actor"))
      .rejects.toThrow(/主視覺.*連結 1.*文字[\s\S]*導覽.*\/blog.*名稱/);
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(DEFAULT_HOMEPAGE);
    expect(await history("homepage")).toHaveLength(0);
    expect(await pageDraftUseCases.get("homepage")).not.toBeNull();
  });

  it("再次清理的結果與已預覽的草稿不同時拒絕發布，公開內容不變", async () => {
    // 模擬清理規則更新前存下的草稿
    const content = { ...about('<p>好</p><p onclick="x()">舊</p>'), aboutAllowRawHtml: true };
    const { revision } = await prisma.pageDraft.create({ data: { page: "about", baseRevision: 0, content } });

    await expect(pageDraftUseCases.publish("about", { revision }, "actor"))
      .rejects.toMatchObject({ status: 400, message: expect.stringContaining("重新儲存並預覽") });
    expect((await siteSettingsUseCases.getDefault())?.aboutContent ?? null).toBeNull();
    expect(await pageDraftUseCases.get("about")).toMatchObject({ content });
  });

  it("發布引用已刪除媒體的草稿時拒絕", async () => {
    const upload = await prisma.upload.create({ data: { originalName: "a.png", storageKey: "a.png", mimeType: "image/png", size: 1, deletedAt: new Date() } });
    const { revision } = await pageDraftUseCases.save("about", { content: about(`<img src="/api/files/${upload.id}">`), revision: 0 }, "actor");
    await expect(pageDraftUseCases.publish("about", { revision }, "actor")).rejects.toThrow("媒體已被刪除");
    expect((await siteSettingsUseCases.getDefault())?.aboutContent ?? null).toBeNull();
    expect(await pageDraftUseCases.get("about")).not.toBeNull();
  });

  it.each([
    ["homepage", titled("新標題"), { sections: DEFAULT_HOMEPAGE.sections }],
    ["about", about("<p>新</p>"), { aboutContent: null }],
  ] as const)("發布 %s：更新公開內容、版本只增加一筆、移除草稿", async (page, content, before) => {
    const { revision } = await pageDraftUseCases.save(page, { content, revision: 0 }, "actor");
    await pageDraftUseCases.publish(page, { revision }, "actor");

    const published = page === "homepage" ? await siteAppearanceUseCases.getHomepage() : await siteSettingsUseCases.getDefault();
    expect(published).toMatchObject(content);
    const rows = await history(page);
    expect(rows).toMatchObject([{ kind: "UPDATE" }]);
    expect((await revisionsUseCases.getRevision(page, SINGLETON_ID, rows[0].id))?.snapshot).toMatchObject(before);
    expect(await pageDraftUseCases.get(page)).toBeNull();
  });

  describe("頁面開關", () => {
    const switches = async () => {
      const { showBlogLink, showAbout, showCases } = (await prisma.siteSetting.findUnique({ where: { key: "default" } }))!;
      return { showBlogLink, showAbout, showCases };
    };
    beforeEach(() => prisma.siteSetting.create({ data: { key: "default", siteName: "站名", showAbout: true } }));

    it("儲存草稿時公開頁不變，預覽已反映；發布後才生效", async () => {
      const { revision } = await save({ ...DEFAULT_HOMEPAGE, showBlogLink: false, showAbout: false, showCases: false });
      const content = (await pageDraftUseCases.get("homepage"))!.content as Homepage;

      expect(await switches()).toEqual({ showBlogLink: true, showAbout: true, showCases: true });
      expect(await getPublishedPages()).toMatchObject({ blog: true, about: true });
      expect(await getPublishedPages(toRenderableHomepage(content))).toMatchObject({ blog: false, about: false, cases: false });

      const { changedFields } = await pageDraftUseCases.publish("homepage", { revision }, "actor");
      expect(changedFields).toEqual(["showBlogLink", "showAbout", "showCases"]);
      expect(await switches()).toEqual({ showBlogLink: false, showAbout: false, showCases: false });
      expect((await siteSettingsUseCases.getDefault())?.siteName).toBe("站名");
    });

    it("沒有開關欄位的舊草稿發布後沿用公開的值，也不記為變更", async () => {
      const { revision } = await save(titled("舊草稿"));
      const { changedFields } = await pageDraftUseCases.publish("homepage", { revision }, "actor");

      expect(changedFields).toEqual(["sections"]);
      expect(await switches()).toEqual({ showBlogLink: true, showAbout: true, showCases: true });
    });

    it("頁首與頁尾的開關預設開啟，發布後才寫入", async () => {
      const read = () => siteSettingsUseCases.getDefault();
      expect(await read()).toMatchObject({ showSearchEntry: true, showFooterSocial: true, showFooterNewsletter: true });
      const { revision } = await save({ ...DEFAULT_HOMEPAGE, showSearchEntry: false, showFooterSocial: false, showFooterNewsletter: false });
      expect(await read()).toMatchObject({ showSearchEntry: true, showFooterSocial: true, showFooterNewsletter: true });

      const { changedFields } = await pageDraftUseCases.publish("homepage", { revision }, "actor");
      expect(changedFields).toEqual(["showSearchEntry", "showFooterSocial", "showFooterNewsletter"]);
      expect(await read()).toMatchObject({ showSearchEntry: false, showFooterSocial: false, showFooterNewsletter: false, showNewsletter: false });
    });

    it("只改開關也留下變更紀錄，還原後先放進草稿，發布才恢復", async () => {
      await siteAppearanceUseCases.updateHomepage({ ...DEFAULT_HOMEPAGE, showAbout: false });
      const [row] = await history("homepage");
      expect((await revisionsUseCases.describeRevision("homepage", SINGLETON_ID, row.id)).changes)
        .toEqual([{ label: "關於我：公開頁面並顯示在導覽", revision: "是", current: "否" }]);

      await revisionsUseCases.restoreRevision("homepage", SINGLETON_ID, row.id, { actorId: "actor" });
      expect((await switches()).showAbout).toBe(false);
      const { revision } = (await pageDraftUseCases.get("homepage"))!;
      await pageDraftUseCases.publish("homepage", { revision }, "actor");
      expect((await switches()).showAbout).toBe(true);
    });

    it("還原沒有開關欄位的舊版本時保留目前的開關", async () => {
      const { id } = await prisma.contentRevision.create({
        data: { resourceType: "homepage", resourceId: SINGLETON_ID, kind: "UPDATE", snapshot: titled("舊版本") as object },
      });
      await revisionsUseCases.restoreRevision("homepage", SINGLETON_ID, id, { actorId: "actor" });
      expect((await pageDraftUseCases.get("homepage"))!.content).toMatchObject({ showBlogLink: true, showAbout: true, showCases: true });
    });

    it("還原含舊開關欄位的站點設定版本，不改變開關", async () => {
      const { id } = await prisma.contentRevision.create({
        data: { resourceType: "site-settings", resourceId: SINGLETON_ID, kind: "UPDATE", snapshot: { siteName: "舊站名", showAbout: false } },
      });
      await revisionsUseCases.restoreRevision("site-settings", SINGLETON_ID, id, { actorId: "actor" });
      expect((await siteSettingsUseCases.getDefault())?.siteName).toBe("舊站名");
      expect((await switches()).showAbout).toBe(true);
    });
  });

  it("只能發布看過的草稿版本", async () => {
    const first = await save(titled("甲"));
    await save(titled("乙"), first.revision);
    await expect(pageDraftUseCases.publish("homepage", { revision: first.revision }, "actor")).rejects.toMatchObject({ status: 412 });
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(DEFAULT_HOMEPAGE);
  });

  it("公開內容在草稿建立後已改變時，確認後才發布", async () => {
    const { revision } = await save(titled("草稿"));
    await siteAppearanceUseCases.updateHomepage(titled("直接更新"));
    const seen = await pageDraftUseCases.publicRevision("homepage");
    await expect(pageDraftUseCases.publish("homepage", { revision }, "actor"))
      .rejects.toMatchObject({ status: 428, publicRevision: seen });
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(titled("直接更新"));

    // 確認之後公開內容又改變：同意的是舊版本，須再次確認
    await siteAppearanceUseCases.updateHomepage(titled("又更新"));
    const latest = await pageDraftUseCases.publicRevision("homepage");
    await expect(pageDraftUseCases.publish("homepage", { revision, confirm: seen }, "actor"))
      .rejects.toMatchObject({ status: 428, publicRevision: latest });
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(titled("又更新"));

    await expect(pageDraftUseCases.publish("homepage", { revision, confirm: latest }, "actor"))
      .resolves.toMatchObject({ changedFields: ["sections"] });
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(titled("草稿"));
    expect(await history("homepage")).toHaveLength(3);
  });

  it("沒有草稿時捨棄回可理解的錯誤", async () => {
    await expect(pageDraftUseCases.discard("homepage", { revision: 0 })).rejects.toMatchObject({ status: 404 });
    await expect(pageDraftUseCases.discard("homepage", { revision: 5 })).rejects.toMatchObject({ status: 412 });
  });

  it("兩個同時的發布只有一個成功，另一個回草稿已變更", async () => {
    const { revision } = await save(titled("甲"));
    let attempts: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('page-draft:homepage', 0))`;
      attempts = Promise.allSettled([1, 2].map(() => pageDraftUseCases.publish("homepage", { revision }, "actor")));
      await waitUntilBlocked(tx, 2);
    });
    const results = await attempts!;
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(results.find(({ status }) => status === "rejected")).toMatchObject({ reason: { status: 412 } });
    expect(await history("homepage")).toHaveLength(1);
  });

  it("以編輯畫面載入時的公開版本為基準，晚建立的草稿仍會提醒", async () => {
    const loaded = await pageDraftUseCases.publicRevision("homepage");
    await siteAppearanceUseCases.updateHomepage(titled("別人先改"));
    const { revision } = await pageDraftUseCases.save("homepage", { content: titled("草稿"), revision: 0, publicRevision: loaded }, "actor");
    await expect(pageDraftUseCases.publish("homepage", { revision }, "actor")).rejects.toMatchObject({ status: 428 });
  });

  it("以自己的內容取代較新的草稿時，仍以較舊的公開版本為基準", async () => {
    const loadedByA = await pageDraftUseCases.publicRevision("homepage");
    const byB = await save(titled("B 第一版"));
    await pageDraftUseCases.publish("homepage", { revision: byB.revision }, "b");
    const loadedByB = await pageDraftUseCases.publicRevision("homepage");
    const newer = await pageDraftUseCases.save("homepage", { content: titled("B 第二版"), revision: 0, publicRevision: loadedByB }, "b");

    const replaced = await pageDraftUseCases.save("homepage", { content: titled("A"), revision: newer.revision, publicRevision: loadedByA }, "a");

    await expect(pageDraftUseCases.publish("homepage", { revision: replaced.revision }, "a")).rejects.toMatchObject({ status: 428 });
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(titled("B 第一版"));
  });

  it("首頁預覽指定未發布的文章時不顯示", async () => {
    const data = { excerpt: "摘要", content: "內文" };
    const published = await prisma.post.create({ data: { ...data, slug: "p", title: "公開文章", status: "PUBLISHED", publishedAt: new Date(0) } });
    const hidden = await prisma.post.create({ data: { ...data, slug: "d", title: "未發布文章" } });
    const content = titled("甲");
    content.sections.find(({ key }) => key === "featured")!.postIds = [published.id, hidden.id];

    const { sections } = await getEditorialHome(toRenderableHomepage(content));
    expect(sections.find(({ key }) => key === "featured")?.posts.map(({ title }) => title)).toEqual(["公開文章"]);
    expect(JSON.stringify(sections.map(({ posts }) => posts))).not.toContain("未發布文章");
  });

  it("首頁草稿預覽不顯示隱藏分類，生活區塊的空連結指向 /life", async () => {
    const hidden = await postsUseCases.createCategory({ slug: "secret", name: "隱藏分類名", purpose: "HIDDEN" });
    const daily = await postsUseCases.createCategory({ slug: "daily", name: "生活分類名", purpose: "LIFE" });
    const post = await postsUseCases.createPost({
      slug: "d", title: "日常文章", excerpt: "摘要", content: "內文", status: "PUBLISHED",
      publishedAt: new Date(0), categoryIds: [daily.id],
    });
    const content = titled("甲");
    content.sections.find(({ key }) => key === "topics")!.categoryIds = [hidden.id];
    content.sections.find(({ key }) => key === "life")!.categoryIds = [daily.id, hidden.id];

    const { sections } = await getEditorialHome(toRenderableHomepage(content));

    expect(post.id).toBeTruthy();
    expect(JSON.stringify(sections.map(({ topics, links }) => ({ topics, links })))).not.toContain("隱藏分類名");
    expect(sections.find(({ key }) => key === "life")?.links).toMatchObject([{ href: "/life" }]);
  });

  it.each([
    ["首頁", "homepage", (src: string) => { const home = titled("甲"); home.sections[0].image = src; return home; }],
    ["關於我", "about", (src: string) => about(`<img src="${src}">`)],
  ] as const)("%s草稿引用的媒體不可刪除，捨棄草稿後可以", async (label, page, withMedia) => {
    const upload = await prisma.upload.create({ data: { originalName: "a.png", storageKey: "a.png", mimeType: "image/png", size: 1 } });
    const { revision } = await pageDraftUseCases.save(page, { content: withMedia(`/api/files/${upload.id}`), revision: 0 }, "actor");

    const blocked = await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(upload.id);
    expect(blocked).toMatchObject({ ok: false, reason: "referenced" });
    expect(JSON.stringify(blocked)).toContain(`${label}草稿`);

    await pageDraftUseCases.discard(page, { revision });
    expect(await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(upload.id)).toEqual({ ok: true });
  });
});
