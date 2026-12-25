import type { Prisma } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getEditorialHome } from "@/lib/server/editorial-home";
import { describeFeaturedCaseProblem } from "@/lib/server/featured-case";
import { mediaUseCases } from "@/modules/media";
import { postsUseCases } from "@/modules/posts";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { DEFAULT_HOMEPAGE, type Homepage } from "@/modules/site-appearance/domain/homepage";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const db = createTestPrismaClient();
afterAll(() => db.$disconnect());

const SECRETS = ["機密品牌", "機密指標", "機密備註"];
let industryId: string;
let caseId: string;

const metric = { name: "觸及", value: "+804", period: "2026", basis: "後台", sourceNote: SECRETS[2], public: true };
const createCase = async (slug: string, patch: Record<string, unknown> = {}) => (await postsUseCases.createPost({
  slug, title: "精選的案例", excerpt: "案例摘要", content: "內文", type: "CASE", status: "PUBLISHED", industryId,
  metrics: [metric, { ...metric, name: SECRETS[1], public: false }], brandName: SECRETS[0], ...patch,
})).id;

beforeEach(async () => {
  await truncateAll(db);
  industryId = (await db.industry.create({ data: { id: "cindustry0001", slug: "medical", name: "醫療服務" } })).id;
  caseId = await createCase("demo");
});

const homepage = (id: string): Homepage => ({
  ...DEFAULT_HOMEPAGE,
  sections: DEFAULT_HOMEPAGE.sections.map((section) => (section.key === "cases" ? { ...section, caseId: id } : section)),
});
const section = async (content?: Homepage) => (await getEditorialHome(content)).sections.find(({ key }) => key === "cases");

describe("首頁精選案例（資料庫）", () => {
  it("顯示指定案例的產業、標題、摘要與公開指標，不含內部資料", async () => {
    await siteAppearanceUseCases.updateHomepage(homepage(caseId));

    const shown = await section();

    expect(shown?.featuredCase).toMatchObject({
      href: "/cases/demo", title: "精選的案例", excerpt: "案例摘要", image: null,
      info: { industry: { name: "醫療服務" }, metrics: [{ name: "觸及", value: "+804" }], brandName: null },
    });
    const payload = JSON.stringify(shown);
    for (const secret of SECRETS) expect(payload).not.toContain(secret);
    expect(shown?.links).toEqual([{ label: "所有案例", href: "/cases" }]);
  });

  it("未指定案例時隱藏，不自動挑選", async () => {
    expect(await section(homepage(""))).toBeUndefined();
  });

  it.each<[string, Prisma.PostUpdateInput, string]>([
    ["改為草稿", { status: "DRAFT" }, "尚未公開"],
    ["尚未到發布時間", { publishedAt: new Date(Date.now() + 86_400_000) }, "尚未公開"],
    ["標題仍是範例", { title: "【範例】案例" }, "【範例】"],
    ["改為文章", { type: "ARTICLE" }, "文章"],
    ["刪除", { deletedAt: new Date() }, "刪除"],
  ])("案例%s後整區隱藏、不改用其他案例，後台說明原因", async (_name, data, reason) => {
    await siteAppearanceUseCases.updateHomepage(homepage(caseId));
    await createCase("another");
    await db.post.update({ where: { id: caseId }, data });

    expect(await section()).toBeUndefined();
    expect(await describeFeaturedCaseProblem(caseId)).toContain(reason);
  });

  it("案例頁關閉時隱藏", async () => {
    await siteAppearanceUseCases.updateHomepage(homepage(caseId));
    await siteSettingsUseCases.updateDefault({ showCases: false });

    expect(await section()).toBeUndefined();
  });

  it("只能改選已公開的案例；原本選的案例下架後仍可儲存其他內容", async () => {
    const draft = await createCase("draft", { status: "DRAFT" });
    await expect(siteAppearanceUseCases.updateHomepage(homepage(draft))).rejects.toThrow("已公開的案例");

    await siteAppearanceUseCases.updateHomepage(homepage(caseId));
    await db.post.update({ where: { id: caseId }, data: { status: "DRAFT" } });
    await expect(siteAppearanceUseCases.updateHomepage(homepage(caseId))).resolves.toBeTruthy();
  });

  it("改選標題含「【範例】」的已發布案例被拒", async () => {
    await db.post.update({ where: { id: caseId }, data: { title: "【範例】案例" } });

    await expect(siteAppearanceUseCases.updateHomepage(homepage(caseId))).rejects.toThrow("已公開的案例");
  });

  it("精選案例的封面受媒體引用保護", async () => {
    const upload = await db.upload.create({ data: { originalName: "a.png", storageKey: "a.png", mimeType: "image/png", size: 1 } });
    await db.post.update({ where: { id: caseId }, data: { coverImage: `/api/files/${upload.id}`, coverImageAlt: "封面說明" } });
    await siteAppearanceUseCases.updateHomepage(homepage(caseId));

    expect((await section())?.featuredCase).toMatchObject({ image: `/api/files/${upload.id}`, imageAlt: "封面說明" });
    expect(await mediaUseCases.softDeleteUpload(upload.id)).toMatchObject({ ok: false });
  });
});
