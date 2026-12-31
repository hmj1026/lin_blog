import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { pageDraftUseCases } from "@/modules/page-drafts";
import { postDraftUseCases, postsUseCases } from "@/modules/posts";
import { REVISION_LIMIT, SINGLETON_ID, revisionsUseCases, type RevisionResource } from "@/modules/revisions";
import { securityAdminUseCases } from "@/modules/security-admin";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { createTestPrismaClient, truncateAll, waitUntilBlocked } from "./helpers/db";
import { editPost, restoreVersion } from "./helpers/edit-post";

const prisma = createTestPrismaClient();
const by = { actorId: "actor" };

async function snapshots(resource: RevisionResource, id: string = SINGLETON_ID) {
  const rows = await revisionsUseCases.listRevisions(resource, id);
  return Promise.all(rows.map(async (row) => (await revisionsUseCases.getRevision(resource, id, row.id))!));
}

/** 建立具後台權限的角色與使用者。 */
async function createAdmin(key: string) {
  await prisma.permission.upsert({ where: { key: "admin:access" }, create: { key: "admin:access", name: "後台" }, update: {} });
  const role = await prisma.role.create({ data: { key, name: key, perms: { create: { permissionKey: "admin:access" } } } });
  const user = await prisma.user.create({ data: { email: `${key}@example.com`, password: "secret-hash", name: key, roleId: role.id } });
  return { role, user };
}

describe("變更紀錄（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("首次儲存首頁也保留變更前的內容與操作者", async () => {
    const { user } = await createAdmin("editor");
    await siteAppearanceUseCases.updateHomepage(
      { ...DEFAULT_HOMEPAGE, navItems: [...DEFAULT_HOMEPAGE.navItems].reverse() }, { actorId: user.id });
    expect(await snapshots("homepage")).toMatchObject([{ kind: "UPDATE", actor: "editor", snapshot: DEFAULT_HOMEPAGE }]);
  });

  it("內容沒有變化時不留紀錄", async () => {
    await siteAppearanceUseCases.updateHomepage(DEFAULT_HOMEPAGE, by);
    await siteSettingsUseCases.getOrCreateDefault();
    await siteSettingsUseCases.updateDefault({ siteName: "站名" }, by);
    await siteSettingsUseCases.updateDefault({ siteName: "站名" }, by);
    expect(await snapshots("homepage")).toHaveLength(0);
    expect(await snapshots("site-settings")).toHaveLength(1);
  });

  it("站點設定與關於我各自保留紀錄，且不含寄信設定", async () => {
    await siteSettingsUseCases.getOrCreateDefault();
    await siteSettingsUseCases.updateDefault({ siteName: "新站名" }, by);
    await siteSettingsUseCases.updateAboutContent({ aboutTitle: "關於", aboutContent: "<p>內容</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false }, by);
    await siteSettingsUseCases.updateNewsletterSettings({ newsletterRetentionDays: 90 }, by);
    const settings = await snapshots("site-settings");
    expect(settings).toHaveLength(1);
    expect(settings[0].snapshot).toMatchObject({ siteName: null });
    expect(Object.keys(settings[0].snapshot)).not.toEqual(expect.arrayContaining(["newsletterEmailEnabled"]));
    expect(settings[0].snapshot).not.toHaveProperty("aboutContent");
    expect((await snapshots("about"))[0].snapshot).toEqual({
      aboutTitle: null, aboutContent: null, aboutAllowRawHtml: false, aboutShowRawHtmlToc: false,
      aboutSeoTitle: null, aboutSeoDescription: null, aboutHideTitle: false,
      aboutExcerpt: null, aboutPortrait: null, aboutPortraitAlt: null,
    });
  });

  it("合作邀約、分類與標籤的編輯都保留舊內容", async () => {
    const { revision } = await pageDraftUseCases.save("collaboration", { content: { title: "提案" }, revision: 0 }, by.actorId);
    await pageDraftUseCases.publish("collaboration", { revision }, by.actorId);
    expect((await snapshots("collaboration"))[0].snapshot).toMatchObject({ title: null, published: false });
    const category = await postsUseCases.createCategory({ slug: "a", name: "舊分類" });
    await postsUseCases.updateCategory(category.id, { slug: "a", name: "新分類" }, by);
    expect((await snapshots("category", category.id))[0].snapshot).toMatchObject({ slug: "a", name: "舊分類" });
    const tag = await postsUseCases.createTag({ slug: "t", name: "舊標籤" });
    await postsUseCases.updateTag(tag.id, { slug: "t", name: "新標籤" }, by);
    expect((await snapshots("tag", tag.id))[0].snapshot).toEqual({ slug: "t", name: "舊標籤" });
  });

  it("角色保留權限；使用者不保存密碼，只重設密碼時不留紀錄", async () => {
    const { role, user } = await createAdmin("admin");
    await createAdmin("backup");
    await securityAdminUseCases.updateRole(role.id, { key: "admin", name: "改名", permissionKeys: ["admin:access"] }, by);
    expect((await snapshots("role", role.id))[0].snapshot).toEqual({ key: "admin", name: "admin", permissionKeys: ["admin:access"] });
    const same = { email: user.email, name: "admin", roleId: role.id };
    await securityAdminUseCases.updateUser(user.id, { ...same, password: "new-password" }, by);
    expect(await snapshots("user", user.id)).toHaveLength(0);
    await securityAdminUseCases.updateUser(user.id, { ...same, name: "新名字" }, by);
    expect((await snapshots("user", user.id))[0].snapshot).toEqual(same);
  });

  it("寫入紀錄失敗時，原內容不變", async () => {
    await siteSettingsUseCases.getOrCreateDefault();
    const category = await postsUseCases.createCategory({ slug: "a", name: "舊分類" });
    await prisma.$executeRaw`ALTER TABLE "ContentRevision" ADD CONSTRAINT "reject_all" CHECK (false)`;
    try {
      await expect(siteSettingsUseCases.updateDefault({ siteName: "新站名" }, by)).rejects.toThrow();
      await expect(siteAppearanceUseCases.updateHomepage({ ...DEFAULT_HOMEPAGE, navItems: [...DEFAULT_HOMEPAGE.navItems].reverse() }, by)).rejects.toThrow();
      await expect(postsUseCases.updateCategory(category.id, { slug: "a", name: "新分類" }, by)).rejects.toThrow();
    } finally {
      await prisma.$executeRaw`ALTER TABLE "ContentRevision" DROP CONSTRAINT "reject_all"`;
    }
    expect((await siteSettingsUseCases.getDefault())?.siteName).toBeNull();
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(DEFAULT_HOMEPAGE);
    expect((await postsUseCases.listAllCategories())[0].name).toBe("舊分類");
  });

  it("同時儲存仍依序保留每次變更前的內容，且只修剪該項目", async () => {
    const category = await postsUseCases.createCategory({ slug: "a", name: "0" });
    const other = await postsUseCases.createTag({ slug: "t", name: "舊" });
    await postsUseCases.updateTag(other.id, { slug: "t", name: "新" }, by);
    await prisma.contentRevision.createMany({ data: Array.from({ length: REVISION_LIMIT - 1 }, (_, index) => ({
      resourceType: "category", resourceId: category.id, kind: "UPDATE" as const, snapshot: { name: `old-${index}` },
    })) });
    await Promise.all(["1", "2", "3", "4"].map((name) => postsUseCases.updateCategory(category.id, { slug: "a", name }, by)));
    const rows = await snapshots("category", category.id);
    expect(rows).toHaveLength(REVISION_LIMIT);
    const last = (await postsUseCases.listAllCategories())[0].name;
    expect(rows.slice(0, 4).map(({ snapshot }) => snapshot.name).concat(last).sort()).toEqual(["0", "1", "2", "3", "4"]);
    expect(rows.at(-1)?.snapshot.name).toBe("old-3");
    expect(await snapshots("tag", other.id)).toHaveLength(1);
  });

  it("停用的使用者可復原，但角色已刪除時須先復原角色", async () => {
    await createAdmin("admin");
    const { role, user } = await createAdmin("writer");
    const version = await securityAdminUseCases.getPermissionsVersion();
    await securityAdminUseCases.softDeleteUser(user.id);
    await securityAdminUseCases.softDeleteRole(role.id);
    await expect(securityAdminUseCases.restoreUser(user.id)).rejects.toThrow("請先復原角色");
    expect((await securityAdminUseCases.listDeletedRoles()).map(({ id }) => id)).toEqual([role.id]);
    await securityAdminUseCases.restoreRole(role.id);
    expect(await securityAdminUseCases.restoreUser(user.id)).toMatchObject({ roleId: role.id, deletedAt: null });
    expect(await securityAdminUseCases.listRolePermissions(role.id)).toEqual(["admin:access"]);
    expect(await securityAdminUseCases.getPermissionsVersion()).toBe(version + 4);
    await expect(securityAdminUseCases.restoreUser(user.id)).rejects.toThrow("找不到");
    await expect(securityAdminUseCases.restoreRole(role.id)).rejects.toThrow("找不到");
  });

  it("更新已刪除的角色時拒絕，角色不會因此復原", async () => {
    await createAdmin("admin");
    const role = await prisma.role.create({ data: { key: "old", name: "舊角色", deletedAt: new Date() } });
    await expect(securityAdminUseCases.updateRole(role.id, { key: "old", name: "新名稱", permissionKeys: [] }, by)).rejects.toThrow("請先復原角色");
    expect((await prisma.role.findUniqueOrThrow({ where: { id: role.id } })).deletedAt).not.toBeNull();
  });

  it("復原使用者時記錄時間，讓停用前的登入失效", async () => {
    await createAdmin("admin");
    const { user } = await createAdmin("writer");
    const before = Date.now();
    expect((await securityAdminUseCases.getUserAuthSnapshot(user.id))?.sessionsValidFrom).toBeNull();
    await securityAdminUseCases.softDeleteUser(user.id, {});
    await securityAdminUseCases.restoreUser(user.id);
    expect((await securityAdminUseCases.getUserAuthSnapshot(user.id))!.sessionsValidFrom!.getTime()).toBeGreaterThanOrEqual(before);
  });

  it("不可把使用者改派到已刪除的角色", async () => {
    await createAdmin("admin");
    const { role } = await createAdmin("writer");
    const { user } = await createAdmin("reader");
    await prisma.role.update({ where: { id: role.id }, data: { deletedAt: new Date() } });
    await expect(securityAdminUseCases.updateUser(user.id, { email: user.email, roleId: role.id }, by)).rejects.toThrow("角色已刪除");
  });
});

/** 分類與標籤的合併規則相同，以同一組案例驗證。 */
describe.each([
  { name: "分類", relation: "categories" as const, model: "category" as const,
    merge: postsUseCases.mergeCategory, undo: postsUseCases.undoCategoryMerge, list: postsUseCases.listAllCategories, remove: postsUseCases.removeCategory, restore: postsUseCases.restoreCategory },
  { name: "標籤", relation: "tags" as const, model: "tag" as const,
    merge: postsUseCases.mergeTag, undo: postsUseCases.undoTagMerge, list: postsUseCases.listAllTags, remove: postsUseCases.removeTag, restore: postsUseCases.restoreTag },
])("撤銷 $name 合併", ({ relation, model, merge, undo, list, remove, restore }) => {
  let ids: Record<"a" | "b" | "c", string>;
  beforeEach(async () => {
    await truncateAll(prisma);
    const create = async (slug: string) => {
      const data = { slug, name: slug };
      return (model === "category" ? await prisma.category.create({ data }) : await prisma.tag.create({ data })).id;
    };
    ids = { a: await create("a"), b: await create("b"), c: await create("c") };
    for (const [slug, names] of Object.entries({ only: "a", both: "ab", other: "ac" })) {
      await prisma.post.create({ data: { slug, title: slug, excerpt: "摘要", content: "內文", [relation]: { connect: [...names].map((key) => ({ id: ids[key as "a"] })) } } });
    }
  });
  const relationsOf = async () => Object.fromEntries((await prisma.post.findMany({ include: { categories: true, tags: true } }))
    .map((post) => [post.slug, post[relation].map(({ slug }) => slug).sort().join("")]));
  const setRelations = (slug: string, keys: Array<"a" | "b" | "c">) =>
    prisma.post.update({ where: { slug }, data: { [relation]: { set: keys.map((key) => ({ id: ids[key] })) } } });

  it("恢復來源並把文章搬回，原本就屬於兩邊的文章不變", async () => {
    await merge(ids.a, ids.b);
    expect(await relationsOf()).toEqual({ only: "b", both: "b", other: "bc" });
    expect((await list()).find(({ id }) => id === ids.a)).toMatchObject({ mergedInto: "b" });
    expect(await undo(ids.a)).toMatchObject({ id: ids.a, movedPosts: 3, skippedPosts: 0 });
    expect(await relationsOf()).toEqual({ only: "a", both: "ab", other: "ac" });
    expect((await list()).find(({ id }) => id === ids.a)?.deletedAt).toBeNull();
  });

  /** 以開啟編輯頁當時的內容直接儲存（草稿與排程文章）。 */
  const field = relation === "categories" ? "categoryIds" : "tagIds";
  const open = async (slug: string) => {
    const { id, updatedAt } = await prisma.post.findUniqueOrThrow({ where: { slug } });
    return (keys: Array<"a" | "b" | "c">) => postsUseCases.updatePostWithVersion(id, {
      slug, title: slug, excerpt: "摘要", content: "內文", status: "DRAFT", [field]: keys.map((key) => ids[key]), expectedUpdatedAt: updatedAt,
    });
  };

  it("合併前開啟的分頁直接儲存時改用目標，不掛回已合併的項目", async () => {
    const [only, both] = [await open("only"), await open("both")];
    await merge(ids.a, ids.b);
    expect(await only(["a"])).toMatchObject({ ok: true });
    expect(await both(["a", "b"])).toMatchObject({ ok: true });
    expect(await relationsOf()).toEqual({ only: "b", both: "b", other: "bc" });
  });

  it("合併的目標已刪除時，直接儲存保留與目標的關聯，復原目標後接回", async () => {
    const only = await open("only");
    await merge(ids.a, ids.b);
    await remove(ids.b);
    expect(await only(["a"])).toMatchObject({ ok: true });
    expect(await relationsOf()).toMatchObject({ only: "b" });
  });

  it("只是被刪除、沒有合併的項目，直接儲存時保留關聯", async () => {
    const only = await open("only");
    await remove(ids.a);
    expect(await only(["a"])).toMatchObject({ ok: true });
    expect(await relationsOf()).toMatchObject({ only: "a" });
  });

  it("撤銷會更新被搬回文章的更新時間，撤銷前開啟的分頁不能蓋掉結果；沒搬動的文章不變", async () => {
    await merge(ids.a, ids.b);
    await setRelations("other", ["b"]);
    const [moved, kept] = [await open("only"), await open("other")];
    await undo(ids.a);
    expect(await moved(["b"])).toEqual({ ok: false, reason: "conflict" });
    expect(await relationsOf()).toMatchObject({ only: "a" });
    expect(await kept(["b"])).toMatchObject({ ok: true });
    expect(await prisma.postVersion.count()).toBe(1);
  });

  it("合併後人工調整過的文章保持現狀並回報篇數", async () => {
    await merge(ids.a, ids.b);
    await setRelations("only", ["b", "c"]);
    expect(await undo(ids.a)).toMatchObject({ movedPosts: 2, skippedPosts: 1 });
    expect(await relationsOf()).toEqual({ only: "bc", both: "ab", other: "ac" });
  });

  it("目標已刪除時拒絕，復原目標後可撤銷", async () => {
    await merge(ids.a, ids.b);
    await remove(ids.b);
    await expect(undo(ids.a)).rejects.toThrow("請先復原目標");
    await restore(ids.b);
    expect(await undo(ids.a)).toMatchObject({ skippedPosts: 0 });
  });

  it("連續合併須由晚到早撤銷", async () => {
    await merge(ids.a, ids.b);
    await merge(ids.b, ids.c);
    await expect(undo(ids.a)).rejects.toThrow("撤銷較晚的合併");
    await undo(ids.b);
    expect(await undo(ids.a)).toMatchObject({ skippedPosts: 0 });
    expect(await relationsOf()).toEqual({ only: "a", both: "ab", other: "ac" });
  });

  it("較晚的合併動過相同文章時，須先撤銷較晚的合併", async () => {
    const other = { slug: "d", name: "d" };
    const { id: d } = model === "category" ? await prisma.category.create({ data: other }) : await prisma.tag.create({ data: other });
    await merge(ids.a, ids.b);
    await merge(ids.c, d);
    await expect(undo(ids.a)).rejects.toThrow("請先撤銷該次合併");
    await undo(ids.c);
    expect(await undo(ids.a)).toMatchObject({ skippedPosts: 0 });
    expect(await relationsOf()).toEqual({ only: "a", both: "ab", other: "ac" });
  });

  it("回報的篇數不含垃圾桶中的文章，但仍會搬回", async () => {
    await prisma.post.update({ where: { slug: "only" }, data: { deletedAt: new Date() } });
    await merge(ids.a, ids.b);
    expect(await undo(ids.a)).toMatchObject({ movedPosts: 2, skippedPosts: 0 });
    expect(await relationsOf()).toEqual({ only: "a", both: "ab", other: "ac" });
  });

  it("沒有文章的項目也可撤銷", async () => {
    await prisma.post.deleteMany();
    await merge(ids.a, ids.b);
    expect(await undo(ids.a)).toMatchObject({ movedPosts: 0, skippedPosts: 0 });
  });

  /** 鎖住兩個項目後同時送出操作，確認都在等待才放行。 */
  async function overlap(...operations: Array<() => Promise<unknown>>) {
    let pending: Promise<PromiseSettledResult<unknown>[]> | undefined;
    await prisma.$transaction(async (tx) => {
      const held = { where: { id: { in: [ids.a, ids.b] } }, data: { name: "鎖定" } };
      await (model === "category" ? tx.category.updateMany(held) : tx.tag.updateMany(held));
      pending = Promise.allSettled(operations.map((operation) => operation()));
      await waitUntilBlocked(tx, operations.length);
    });
    return (await pending!).map(({ status }) => status).sort();
  }

  it("同時互相合併只成功一次，文章仍屬於啟用中的項目", async () => {
    expect(await overlap(() => merge(ids.a, ids.b), () => merge(ids.b, ids.a))).toEqual(["fulfilled", "rejected"]);
    const active = (await list()).filter(({ deletedAt }) => !deletedAt).map(({ slug }) => slug);
    expect(active).toHaveLength(2);
    for (const relations of Object.values(await relationsOf())) expect(active).toEqual(expect.arrayContaining([...relations]));
  });

  it("撤銷過或另行復原的合併不能再撤銷，同時撤銷只成功一次", async () => {
    await merge(ids.a, ids.b);
    const results = await Promise.allSettled([undo(ids.a), undo(ids.a)]);
    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    await remove(ids.a);
    expect((await list()).find(({ id }) => id === ids.a)?.mergedInto).toBeUndefined();
    await expect(undo(ids.a)).rejects.toThrow("找不到可撤銷");
  });
});

describe("文章版本（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));

  async function createVersionedPost() {
    const [kept, removed] = await Promise.all(["kept", "removed"].map((slug) => prisma.category.create({ data: { slug, name: slug } })));
    const tag = await prisma.tag.create({ data: { slug: "tag", name: "tag" } });
    const base = { slug: "post", title: "舊標題", excerpt: "摘要", content: "<p>舊內容</p>", status: "PUBLISHED" as const, publishedAt: new Date("2026-01-01T00:00:00Z") };
    const { id } = await postsUseCases.createPost({ ...base, coverImage: "/images/old.png", readingTime: "3 分鐘", featured: true, seoTitle: "舊 SEO", categoryIds: [kept.id, removed.id], tagIds: [tag.id] });
    return { id, base, removed };
  }
  const latest = async (id: string) => (await postsUseCases.listPostVersions(id))!.versions[0];

  it("還原涵蓋新增欄位、略過已刪除的分類，且不改變網址與發布狀態", async () => {
    const { id, base, removed } = await createVersionedPost();
    await postDraftUseCases.withdraw([id], null);
    await postsUseCases.updatePostWithVersion(id, { ...base, slug: "new-slug", title: "新標題", status: "DRAFT", categoryIds: [], tagIds: [] });
    await postsUseCases.removeCategory(removed.id);
    expect((await latest(id)).snapshot).toMatchObject({ slug: "post", featured: true, seoTitle: "舊 SEO" });
    expect(await restoreVersion(id, (await latest(id)).id)).toEqual({ ok: true, skippedCategories: ["removed"], skippedTags: [], warnings: [] });
    const post = await postsUseCases.getPostById(id);
    expect(post).toMatchObject({
      title: "舊標題", coverImage: "/images/old.png", readingTime: "3 分鐘", featured: true, seoTitle: "舊 SEO",
      slug: "new-slug", status: "DRAFT", categories: [{ slug: "kept" }], tags: [{ slug: "tag" }],
    });
    expect(await latest(id)).toMatchObject({ title: "新標題", snapshot: { slug: "new-slug", featured: false } });
  });

  it("未公開文章還原版本：版本欄位整組取代，發布時間與狀態保留", async () => {
    const publishedAt = new Date("2026-02-01T00:00:00Z");
    const old = {
      slug: "draft", title: "舊標題", excerpt: "舊摘要", content: "<p>舊內容</p>", status: "DRAFT" as const, publishedAt,
      seoDescription: "舊描述", ogImage: "/images/old-og.png", allowRawHtml: true, showRawHtmlToc: true,
    };
    const { id } = await postsUseCases.createPost(old);
    const next = {
      ...old, title: "新標題", excerpt: "新摘要", content: "<p>新內容</p>",
      seoDescription: "新描述", ogImage: "/images/new-og.png", allowRawHtml: false, showRawHtmlToc: false,
    };
    await editPost(id, next);

    expect(await restoreVersion(id, (await latest(id)).id)).toMatchObject({ ok: true });

    expect(await postsUseCases.getPostById(id)).toMatchObject(old);
    expect((await postsUseCases.listPostVersions(id))!.versions).toHaveLength(2);
    expect(await latest(id)).toMatchObject({
      title: "新標題", excerpt: "新摘要", content: "<p>新內容</p>",
      snapshot: { seoDescription: "新描述", ogImage: "/images/new-og.png" },
    });
  });

  it("公開文章還原版本後公開讀取不變，發布後才改變並保存版本", async () => {
    const { id, base } = await createVersionedPost();
    await editPost(id, { ...base, title: "新標題", content: "<p>新內容</p>" });
    const read = () => postsUseCases.getReadablePostBySlug({ slug: "post", allowDraft: false });
    const before = (await read())!;
    expect(before).toMatchObject({ title: "新標題" });

    await postDraftUseCases.restoreVersion(id, (await latest(id)).id, { draftRevision: 0 }, null);
    expect(await read()).toEqual(before);
    await postDraftUseCases.publish(id, { revision: (await postDraftUseCases.get(id))!.revision }, null);

    const after = (await read())!;
    expect(after).toMatchObject({ title: "舊標題", content: "<p>舊內容</p>", status: "PUBLISHED", publishedAt: base.publishedAt });
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(await latest(id)).toMatchObject({ title: "新標題", content: "<p>新內容</p>" });
  });

  it("沒有新增欄位的舊版本只還原原本的五個欄位", async () => {
    const { id } = await createVersionedPost();
    const version = await prisma.postVersion.create({ data: { postId: id, title: "更舊", excerpt: "摘要", content: "內容" } });
    await restoreVersion(id, version.id);
    expect(await postsUseCases.getPostById(id)).toMatchObject({ title: "更舊", coverImage: "/images/old.png", featured: true, tags: [{ slug: "tag" }] });
  });

  it("匯入覆寫前保留版本並可還原，略過模式不產生版本", async () => {
    const { id, base } = await createVersionedPost();
    const imported = { slug: base.slug, title: "匯入標題", excerpt: "摘要", content: "<p>匯入</p>" };
    await postsUseCases.importPosts({ posts: [imported], mode: "skip" });
    expect((await postsUseCases.listPostVersions(id))!.versions).toHaveLength(0);
    expect(await postsUseCases.importPosts({ posts: [imported], mode: "overwrite" })).toMatchObject({ updated: 1, errors: [] });
    await restoreVersion(id, (await latest(id)).id);
    expect(await postsUseCases.getPostById(id)).toMatchObject({ title: "舊標題", coverImage: "/images/old.png", seoTitle: "舊 SEO" });
  });
});
