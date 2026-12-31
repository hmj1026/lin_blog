import type { Prisma } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getEditorialHome, getHomepageHealth } from "@/lib/server/storefront";
import { normalizeAdminPostListQuery, postsUseCases } from "@/modules/posts";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { DEFAULT_HOMEPAGE, type Homepage, type HomeSection } from "@/modules/site-appearance/domain/homepage";
import { defaultArrangement } from "@/modules/site-appearance/domain/layout-content";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const db = createTestPrismaClient();
afterAll(() => db.$disconnect());
const HOUR = 3_600_000;
const EVERY = ["posts:write", "pages:draft", "settings:manage"];

let order = 0;
const publish = (data: Partial<Prisma.PostUncheckedCreateInput> & Pick<Prisma.PostCreateInput, "categories"> = {}) => {
  order += 1;
  return db.post.create({
    data: {
      slug: `p${order}`, title: `p${order}`, excerpt: "摘要", content: "內文", status: "PUBLISHED",
      publishedAt: new Date(Date.now() - order * HOUR), ...data,
    } as Prisma.PostCreateInput,
  });
};
const category = (slug: string, purpose: "PROFESSIONAL" | "LIFE" | "HIDDEN" = "PROFESSIONAL", deletedAt: Date | null = null) =>
  db.category.create({ data: { slug, name: slug, purpose, deletedAt } });
const within = (...items: Array<{ id: string }>) => ({ categories: { connect: items.map(({ id }) => ({ id })) } });

/** 不經發布驗證直接寫入，用來重現下架後仍被指定的內容。 */
const save = (patches: Partial<Record<HomeSection["key"], Partial<HomeSection>>>) => {
  const content: Homepage = {
    ...DEFAULT_HOMEPAGE,
    sections: DEFAULT_HOMEPAGE.sections.map((section) => ({ ...section, ...patches[section.key] })),
  };
  const stored = { homeSections: content.sections, navItems: content.navItems };
  return db.siteAppearance.upsert({ where: { key: "default" }, create: { key: "default", ...stored }, update: stored });
};

async function notices() {
  const result = await getHomepageHealth(EVERY);
  return Object.fromEntries(result!.notices.map(({ key, count }) => [key, count]));
}
/** 前台實際顯示的區塊；提醒須與它一致。 */
async function front() {
  const { sections } = await getEditorialHome();
  const find = (key: HomeSection["key"]) => sections.find((section) => section.key === key);
  return { featured: find("featured")?.posts.length ?? 0, life: find("life")?.posts.length ?? 0, cases: Boolean(find("cases")) };
}

describe("首頁提醒與前台公開規則（資料庫）", () => {
  beforeEach(() => truncateAll(db));

  it("草稿、排程、已刪除與案例不算精選或生活文章", async () => {
    const life = await category("life", "LIFE");
    const shown = await publish(within(await category("pro")));
    const draft = await publish({ status: "DRAFT", ...within(life) });
    const scheduled = await publish({ publishedAt: new Date(Date.now() + 24 * HOUR), ...within(life) });
    const deleted = await publish({ deletedAt: new Date(), ...within(life) });
    await publish({ type: "CASE", ...within(life) });
    await save({ featured: { postIds: [draft.id, scheduled.id, shown.id] } });

    expect(await notices()).toMatchObject({ featured: 1, life: 0 });
    expect(await front()).toMatchObject({ featured: 1, life: 0 });
    expect(deleted.id).toBeTruthy();
  });

  it("三篇公開精選且有生活文章時不提醒；雙用途文章算生活文章", async () => {
    const [pro, life] = [await category("pro"), await category("life", "LIFE")];
    const posts = [await publish(within(pro)), await publish(within(pro)), await publish(within(pro, life))];
    await save({ featured: { postIds: posts.map(({ id }) => id) } });

    const result = await notices();

    expect(result).not.toHaveProperty("featured");
    expect(result).not.toHaveProperty("life");
    expect(await front()).toMatchObject({ featured: 3, life: 1 });
  });

  it("生活區塊只指定某分類時，以該分類判斷", async () => {
    const [chosen, other] = [await category("chosen", "LIFE"), await category("other", "LIFE")];
    await publish(within(other));
    await save({ life: { categoryIds: [chosen.id] } });

    expect(await notices()).toMatchObject({ life: 0 });
    expect(await front()).toMatchObject({ life: 0 });
  });

  it("未分類只計算公開中的文章；隱藏分類算已分類，只剩已刪除分類算未分類", async () => {
    await publish();
    await publish(within(await category("hidden", "HIDDEN")));
    await publish(within(await category("gone", "PROFESSIONAL", new Date())));
    await publish({ status: "DRAFT" });
    await publish({ publishedAt: new Date(Date.now() + 24 * HOUR) });
    await publish({ deletedAt: new Date() });
    await publish({ type: "CASE" });

    expect(await notices()).toMatchObject({ uncategorized: 2 });
  });

  it("提醒連到的「已發布＋未分類」清單與計數是同一批文章", async () => {
    const bare = await publish();
    const gone = await publish(within(await category("gone", "PROFESSIONAL", new Date())));
    await publish(within(await category("kept")));
    await publish(within(await category("hidden", "HIDDEN")));
    await publish({ status: "DRAFT" });
    await publish({ type: "CASE" });
    const filter = normalizeAdminPostListQuery({ status: "PUBLISHED", category: "none", pageSize: "1" });

    const first = await postsUseCases.listAdminPosts({ ...filter, type: "ARTICLE" });
    const second = await postsUseCases.listAdminPosts({ ...filter, type: "ARTICLE", page: 2 });

    expect(first.pagination.total).toBe((await notices()).uncategorized);
    expect([...first.data, ...second.data].map(({ id }) => id).sort()).toEqual([bare.id, gone.id].sort());
  });

  it("精選案例公開時不提醒；下架或案例頁關閉時與前台一起隱藏", async () => {
    const shown = await publish({ type: "CASE" });
    await save({ cases: { caseId: shown.id } });
    expect(await notices()).not.toHaveProperty("case");
    expect((await front()).cases).toBe(true);

    await db.post.update({ where: { id: shown.id }, data: { status: "DRAFT" } });
    expect(await notices()).toMatchObject({ case: 0 });
    expect((await front()).cases).toBe(false);

    await db.post.update({ where: { id: shown.id }, data: { status: "PUBLISHED" } });
    await siteAppearanceUseCases.updateHomepage({ ...await siteAppearanceUseCases.getHomepage(), showCases: false });
    expect(await notices()).toMatchObject({ case: 0 });
    expect((await front()).cases).toBe(false);
  });

  it("啟用 V9 時依 V9 編排判斷區塊開關；精選下架時說明由最新文章補位，未選滿不提醒", async () => {
    const pro = await category("pro");
    const [shown, draft] = [await publish(within(pro)), await publish({ status: "DRAFT", ...within(pro) })];
    // 共用區塊的開關與 V9 相反：只看編排
    await save({ featured: { enabled: false, postIds: [shown.id, shown.id] }, life: { enabled: false }, cases: { enabled: true } });
    const arrangement = defaultArrangement("V9");
    await db.siteAppearance.update({ where: { key: "default" }, data: {
      layoutKey: "CLASSIC", layoutSelection: { layout: "V9", legacy: "CLASSIC" },
      arrangements: { V9: { ...arrangement, blocks: arrangement.blocks.map((block) => (block.key === "cases" ? { ...block, enabled: false } : block)) } },
    } });
    expect(await notices()).toEqual({ life: 0 });

    await save({ featured: { enabled: false, postIds: [shown.id, draft.id] } });
    const { notices: list } = (await getHomepageHealth(EVERY))!;
    expect(list.find(({ key }) => key === "featured")).toMatchObject({ count: 1, message: "編輯精選有 1 篇原文章已下架，目前以最新文章補位" });
  });

  it("關閉的首頁區塊不提醒；啟用經典版標示為準備項目", async () => {
    await save({ featured: { enabled: false }, life: { enabled: false }, cases: { enabled: false } });
    await siteAppearanceUseCases.changeLayout({ layout: "CLASSIC" });

    expect(await getHomepageHealth(EVERY)).toEqual({ preparation: true, notices: [] });

    await siteAppearanceUseCases.changeLayout({ layout: "NOTEBOOK" });
    expect((await getHomepageHealth(EVERY))!.preparation).toBe(false);
  });
});
