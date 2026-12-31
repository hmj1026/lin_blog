import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pageDraftUseCases, type DraftPage } from "@/modules/page-drafts";
import { postsUseCases } from "@/modules/posts";
import { SINGLETON_ID, revisionsUseCases, type RestoreOptions, type RevisionResource } from "@/modules/revisions";
import { securityAdminUseCases } from "@/modules/security-admin";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";
import { sitePagesUseCases } from "@/modules/site-pages";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const { describeRevision, restoreRevision } = revisionsUseCases;
const by = { actorId: "actor" };

const prisma = createTestPrismaClient();
const newest = async (resource: RevisionResource, id: string = SINGLETON_ID) => (await revisionsUseCases.listRevisions(resource, id))[0];
const restoreNewest = async (resource: RevisionResource, id: string = SINGLETON_ID) =>
  restoreRevision(resource, id, (await newest(resource, id)).id, by);

describe("還原變更紀錄（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  /** 發布目前的草稿。 */
  async function publish(page: DraftPage) {
    await pageDraftUseCases.publish(page, { revision: (await pageDraftUseCases.get(page))!.revision }, "actor");
  }

  /** 以草稿發布合作邀約。 */
  async function publishCollaboration(content: object) {
    await pageDraftUseCases.save("collaboration", { content, revision: 0 }, "actor");
    await publish("collaboration");
  }

  it("差異不列出兩邊都是空白（null 與空字串）的欄位", async () => {
    await siteSettingsUseCases.updateDefault({ featuredTitle: "", latestDesc: "" });
    await siteSettingsUseCases.updateDefault({ featuredTitle: null, latestDesc: "新說明" });

    const detail = await describeRevision("site-settings", SINGLETON_ID, (await newest("site-settings")).id);

    expect(detail.changes).toEqual([{ label: "最新文章區塊說明", revision: "（空白）", current: "新說明" }]);
  });

  it("首頁還原只放進草稿；發布後再還原「還原前」那一筆即可反悔", async () => {
    const homepage = structuredClone(DEFAULT_HOMEPAGE);
    homepage.sections[0].title = "新標題";
    homepage.sections[3].links = [{ label: "全部", href: "/blog" }];
    await siteAppearanceUseCases.updateHomepage(homepage);

    const detail = await describeRevision("homepage", SINGLETON_ID, (await newest("homepage")).id);
    expect(detail.changes).toEqual([
      { label: "主視覺：標題", revision: "（空白）", current: "新標題" },
      { label: "最新文章：連結", revision: "所有文章（預設網址）", current: "全部（/blog）" },
    ]);

    expect(await restoreNewest("homepage")).toEqual({ fields: ["sections"], audit: {} });
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(homepage);
    // 草稿另外帶有目前的頁面開關
    expect((await pageDraftUseCases.get("homepage"))?.content).toMatchObject(DEFAULT_HOMEPAGE);
    expect(await revisionsUseCases.listRevisions("homepage", SINGLETON_ID)).toHaveLength(1);

    await publish("homepage");
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(DEFAULT_HOMEPAGE);
    expect(await newest("homepage")).toMatchObject({ kind: "RESTORE" });
    await restoreNewest("homepage");
    await publish("homepage");
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(homepage);
  });

  it("已有未發布草稿時，同意取代後才還原到草稿，前台不變", async () => {
    const published = structuredClone(DEFAULT_HOMEPAGE);
    published.sections[0].title = "公開";
    const editing = structuredClone(DEFAULT_HOMEPAGE);
    editing.sections[0].title = "編輯中";
    await siteAppearanceUseCases.updateHomepage(published);
    await pageDraftUseCases.save("homepage", { content: editing, revision: 0 }, "actor");

    const { id } = await newest("homepage");
    const seen = (await pageDraftUseCases.get("homepage"))!.revision;
    const restore = (options: RestoreOptions) => restoreRevision("homepage", SINGLETON_ID, id, by, options);
    await expect(restore({ draftRevision: seen })).rejects.toMatchObject({ status: 428 });
    // 使用者看到的草稿不是最新的，即使同意取代也不覆蓋
    await expect(restore({ replaceDraft: true, draftRevision: seen - 1 })).rejects.toMatchObject({ status: 412 });
    await expect(restore({ replaceDraft: true })).rejects.toMatchObject({ status: 412 });
    expect((await pageDraftUseCases.get("homepage"))?.content).toEqual(editing);
    await restore({ replaceDraft: true, draftRevision: seen });
    expect((await pageDraftUseCases.get("homepage"))?.content).toMatchObject(DEFAULT_HOMEPAGE);
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(published);
  });

  it("關於我還原到草稿時不改變公開內容", async () => {
    await siteSettingsUseCases.getOrCreateDefault();
    await siteSettingsUseCases.updateAboutContent({ aboutTitle: "新", aboutContent: "<p>新</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false });
    await restoreNewest("about");
    expect((await pageDraftUseCases.get("about"))?.content).toMatchObject({ aboutTitle: null, aboutContent: "" });
    expect(await siteSettingsUseCases.getDefault()).toMatchObject({ aboutTitle: "新" });
  });

  it("新增區塊前保存的首頁紀錄仍可還原，新區塊使用預設", async () => {
    const older = structuredClone(DEFAULT_HOMEPAGE.sections).filter(({ key }) => key !== "topics").reverse();
    await prisma.siteAppearance.create({ data: { key: "default", homeSections: older } });
    await siteAppearanceUseCases.updateHomepage(DEFAULT_HOMEPAGE);
    await restoreNewest("homepage");
    await publish("homepage");
    const { sections } = await siteAppearanceUseCases.getHomepage();
    expect(sections.map(({ key }) => key)).toEqual(["life", "about", "cases", "latest", "featured", "topics", "hero"]);
  });

  it("站點設定、關於我與合作邀約各自還原，互不影響", async () => {
    await siteSettingsUseCases.getOrCreateDefault();
    await siteSettingsUseCases.updateDefault({ siteName: "甲" });
    await siteSettingsUseCases.updateDefault({ siteName: "乙" });
    await siteSettingsUseCases.updateAboutContent({ aboutTitle: "關於", aboutContent: "<p>內容</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false });
    await siteSettingsUseCases.updateNewsletterSettings({ newsletterRetentionDays: 90 });
    await publishCollaboration({ title: "提案", published: true });
    await restoreNewest("site-settings");
    expect(await siteSettingsUseCases.getDefault()).toMatchObject({ siteName: "甲", aboutTitle: "關於", newsletterRetentionDays: 90 });
    await restoreNewest("about");
    await publish("about");
    expect(await siteSettingsUseCases.getDefault()).toMatchObject({ siteName: "甲", aboutTitle: null, aboutContent: "" });
    await restoreNewest("collaboration");
    // 還原只放進草稿，發布後公開頁才改變
    expect(await sitePagesUseCases.getCollaboration()).toMatchObject({ title: "提案", published: true });
    await publish("collaboration");
    expect(await sitePagesUseCases.getCollaboration()).toMatchObject({ title: null, published: false });
    expect(await newest("collaboration")).toMatchObject({ kind: "RESTORE" });
  });

  it("合作邀約已有草稿時，比較以草稿為準，同意取代後才還原", async () => {
    await publishCollaboration({ title: "公開" });
    await pageDraftUseCases.save("collaboration", { content: { title: "編輯中" }, revision: 0 }, "actor");
    const { id } = await newest("collaboration");
    expect((await describeRevision("collaboration", SINGLETON_ID, id)).changes)
      .toEqual([{ label: "標題", revision: "（空白）", current: "編輯中" }]);
    const draftRevision = (await pageDraftUseCases.get("collaboration"))!.revision;
    await expect(restoreRevision("collaboration", SINGLETON_ID, id, by, { draftRevision })).rejects.toMatchObject({ status: 428 });
    await restoreRevision("collaboration", SINGLETON_ID, id, by, { draftRevision, replaceDraft: true });
    expect((await pageDraftUseCases.get("collaboration"))?.content).toMatchObject({ title: null });
    expect(await sitePagesUseCases.getCollaboration()).toMatchObject({ title: "公開" });
  });

  it("紀錄缺少後來新增的欄位時，保留目前值", async () => {
    await publishCollaboration({ title: "目前", seoTitle: "目前 SEO" });
    const { id } = await prisma.contentRevision.create({ data: { resourceType: "collaboration", resourceId: SINGLETON_ID, kind: "UPDATE", snapshot: { title: "以前", removed: "已移除的欄位" } } });
    await restoreRevision("collaboration", SINGLETON_ID, id, by);
    await publish("collaboration");
    expect(await sitePagesUseCases.getCollaboration()).toMatchObject({ title: "以前", seoTitle: "目前 SEO" });
  });

  it("還原的內容引用已刪除的媒體時拒絕發布，且不改變目前內容", async () => {
    const upload = await prisma.upload.create({ data: { originalName: "a.png", storageKey: "a.png", mimeType: "image/png", size: 1 } });
    await publishCollaboration({ content: `<img src="/api/files/${upload.id}">` });
    await publishCollaboration({ content: "<p>新內容</p>" });
    await prisma.upload.update({ where: { id: upload.id }, data: { deletedAt: new Date() } });
    await restoreNewest("collaboration");
    await expect(publish("collaboration")).rejects.toThrow("媒體已被刪除");
    expect(await sitePagesUseCases.getCollaboration()).toMatchObject({ content: "<p>新內容</p>" });
  });

  it.each([
    [true, "精選文章、已刪除的項目"],
    [false, "未公開的文章、已刪除的項目"],
  ])("首頁指定的文章以標題比較；可讀未公開文章為 %j 時看到「%s」", async (canReadUnpublishedPosts, expected) => {
    const post = await prisma.post.create({ data: { slug: "p", title: "精選文章", excerpt: "摘要", content: "內文" } });
    const withPosts = (postIds: string[]) => {
      const homepage = structuredClone(DEFAULT_HOMEPAGE);
      homepage.sections.find(({ key }) => key === "featured")!.postIds = postIds;
      return homepage;
    };
    const { id } = await prisma.contentRevision.create({ data: { resourceType: "homepage", resourceId: SINGLETON_ID, kind: "UPDATE", snapshot: withPosts([post.id, "cmissing00000"]) } });
    expect((await describeRevision("homepage", SINGLETON_ID, id, { canReadUnpublishedPosts })).changes)
      .toEqual([expect.objectContaining({ revision: expected, current: "（空白）" })]);
  });

  it("還原期間訂閱區塊被切換時，不會改回舊值", async () => {
    await siteSettingsUseCases.getOrCreateDefault();
    await siteSettingsUseCases.updateDefault({ siteName: "甲" });
    const update = siteSettingsUseCases.updateDefault;
    const spy = vi.spyOn(siteSettingsUseCases, "updateDefault").mockImplementationOnce(async (...args) => {
      await update({ showNewsletter: true });
      return update(...args);
    });
    await restoreNewest("site-settings");
    spy.mockRestore();
    expect(await siteSettingsUseCases.getDefault()).toMatchObject({ siteName: null, showNewsletter: true });
  });

  it("沒有訂閱設定權限時，不能藉由還原切換訂閱區塊", async () => {
    await siteSettingsUseCases.getOrCreateDefault();
    await siteSettingsUseCases.updateDefault({ showNewsletter: true });
    const result = await restoreNewest("site-settings");
    expect(result).toEqual({ missingPermission: "subscribers:configure" });
    expect((await siteSettingsUseCases.getDefault())?.showNewsletter).toBe(true);
  });

  it.each(["newsletterTitle", "newsletterDesc", "newsletterConfirmHint"] as const)(
    "沒有訂閱設定權限時，不能藉由還原改回 %s",
    async (field) => {
      await siteSettingsUseCases.getOrCreateDefault();
      await siteSettingsUseCases.updateDefault({ [field]: "目前的文案" });
      const result = await restoreNewest("site-settings");
      expect(result).toEqual({ missingPermission: "subscribers:configure" });
      expect((await siteSettingsUseCases.getDefault())?.[field]).toBe("目前的文案");
    },
  );

  it("改版前存下的超長文案不擋只改其他欄位的儲存與還原", async () => {
    const overlong = "字".repeat(101);
    await prisma.siteSetting.create({ data: { key: "default", newsletterTitle: overlong } });
    await siteSettingsUseCases.updateDefault({ siteName: "甲" });

    await restoreNewest("site-settings");

    expect(await siteSettingsUseCases.getDefault()).toMatchObject({ siteName: null, newsletterTitle: overlong });
  });

  it("網址代稱已被其他分類使用時，指出衝突的內容", async () => {
    const category = await postsUseCases.createCategory({ slug: "old", name: "分類", purpose: "LIFE" });
    await postsUseCases.updateCategory(category.id, { slug: "new", name: "分類", purpose: "PROFESSIONAL" });
    const other = await postsUseCases.createCategory({ slug: "old", name: "其他" });
    await expect(restoreNewest("category", category.id)).rejects.toThrow("網址代稱「old」已被其他項目");
    await postsUseCases.updateCategory(other.id, { slug: "other", name: "其他" });
    await restoreNewest("category", category.id);
    expect(await postsUseCases.getCategoryBySlug("old")).toMatchObject({ purpose: "LIFE" });
    await postsUseCases.removeCategory(category.id);
    await expect(restoreNewest("category", category.id)).rejects.toThrow("請先復原項目");
  });

  it("合併紀錄不可當成一般版本還原", async () => {
    const [a, b] = await Promise.all(["a", "b"].map((slug) => postsUseCases.createTag({ slug, name: slug })));
    await postsUseCases.mergeTag(a.id, b.id);
    await expect(restoreNewest("tag", a.id)).rejects.toThrow("垃圾桶撤銷");
  });

  it("還原角色與使用者仍受最後一位管理者保護，且不改變密碼", async () => {
    await prisma.permission.createMany({ data: [{ key: "admin:access", name: "後台" }, { key: "posts:write", name: "文章" }] });
    const plain = await prisma.role.create({ data: { key: "plain", name: "一般" } });
    const admin = await prisma.role.create({ data: { key: "admin", name: "管理員" } });
    const user = await prisma.user.create({ data: { email: "a@example.com", password: "hash", roleId: plain.id } });
    await securityAdminUseCases.updateRole(admin.id, { key: "admin", name: "管理員", permissionKeys: ["admin:access"] });
    await securityAdminUseCases.updateUser(user.id, { email: "a@example.com", roleId: admin.id, password: "changed" });
    const { password } = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });

    const detail = await describeRevision("role", admin.id, (await newest("role", admin.id)).id);
    expect(detail.changes).toEqual([{ label: "權限", revision: "（空白）", current: "後台" }]);
    expect((await describeRevision("user", user.id, (await newest("user", user.id)).id)).changes)
      .toEqual([{ label: "角色", revision: "一般", current: "管理員" }]);
    await expect(restoreNewest("role", admin.id)).rejects.toThrow("至少需要保留一位");
    await expect(restoreNewest("user", user.id)).rejects.toThrow("至少需要保留一位");

    await prisma.user.create({ data: { email: "b@example.com", password: "hash", roleId: admin.id } });
    expect(await restoreNewest("user", user.id)).toEqual({ fields: ["roleId"], audit: { fromRoleId: admin.id, toRoleId: plain.id } });
    expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ roleId: plain.id, password });
  });
});
