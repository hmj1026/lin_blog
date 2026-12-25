import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { describeRevision, restoreRevision } from "@/lib/server/revisions";
import { pageDraftUseCases } from "@/modules/page-drafts";
import { SINGLETON_ID, revisionsUseCases } from "@/modules/revisions";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

vi.mock("@/lib/server/revision-context", () => ({ revisionContext: async (kind = "UPDATE") => ({ actorId: "actor", kind }) }));
vi.mock("@/lib/api-utils", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api-utils")>(),
  requirePermission: vi.fn(async () => null),
}));

const prisma = createTestPrismaClient();

const base = { aboutTitle: "關於", aboutContent: "<p>內容</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false };
const seo = { aboutSeoTitle: "搜尋標題", aboutSeoDescription: "搜尋說明", aboutHideTitle: true };
const current = () => siteSettingsUseCases.getDefault();
const draft = () => pageDraftUseCases.get("about");
const save = async (content: object) =>
  pageDraftUseCases.save("about", { content, revision: (await draft())?.revision ?? 0 }, "actor");
const publish = async () => pageDraftUseCases.publish("about", { revision: (await draft())!.revision }, "actor");
const revisions = () => revisionsUseCases.listRevisions("about", SINGLETON_ID);

describe("關於我 SEO 與標題區欄位（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("預設為空白且不隱藏標題區", async () => {
    expect(await siteSettingsUseCases.getOrCreateDefault())
      .toMatchObject({ aboutSeoTitle: null, aboutSeoDescription: null, aboutHideTitle: false });
  });

  it("一般設定與關於我互不覆寫；直接儲存未帶新欄位時保留目前值", async () => {
    await siteSettingsUseCases.updateAboutContent({ ...base, ...seo });
    await siteSettingsUseCases.updateDefault({ siteName: "甲" });
    expect(await current()).toMatchObject({ siteName: "甲", ...seo });

    await siteSettingsUseCases.updateAboutContent({ ...base, aboutTitle: "新標題" });
    expect(await current()).toMatchObject({ siteName: "甲", aboutTitle: "新標題", ...seo });

    await siteSettingsUseCases.updateAboutContent({ ...base, aboutSeoTitle: "  ", aboutHideTitle: false });
    expect(await current()).toMatchObject({ aboutSeoTitle: null, aboutSeoDescription: "搜尋說明", aboutHideTitle: false });
  });

  it("草稿發布前不公開，發布後寫入並記入變更紀錄", async () => {
    await siteSettingsUseCases.updateAboutContent(base);
    await save({ ...base, ...seo });
    expect(await current()).toMatchObject({ aboutSeoTitle: null, aboutHideTitle: false });

    const { changedFields } = await publish();

    expect(changedFields.sort()).toEqual(Object.keys(seo).sort());
    expect(await current()).toMatchObject(seo);
    expect(await revisions()).toHaveLength(1);
  });

  it("沒有新欄位的舊草稿可讀取，發布後不改變目前的值", async () => {
    await siteSettingsUseCases.updateAboutContent({ ...base, ...seo });
    await save({ ...base, aboutContent: "<p>舊草稿</p>" });
    expect((await draft())!.content).not.toHaveProperty("aboutSeoTitle");

    const { changedFields } = await publish();

    expect(changedFields).toEqual(["aboutContent"]);
    expect(await current()).toMatchObject({ aboutContent: "<p>舊草稿</p>", ...seo });
  });

  it("還原到草稿後發布，回到先前的 SEO 與標題區設定", async () => {
    await siteSettingsUseCases.updateAboutContent({ ...base, ...seo });
    await siteSettingsUseCases.updateAboutContent({
      ...base, aboutSeoTitle: "改過", aboutSeoDescription: null, aboutHideTitle: false,
    });
    const [newest] = await revisions();

    await restoreRevision("about", SINGLETON_ID, newest.id);
    expect((await draft())!.content).toMatchObject(seo);
    expect(await current()).toMatchObject({ aboutSeoTitle: "改過" });
    await publish();

    expect(await current()).toMatchObject(seo);
  });

  it("舊草稿沒有新欄位時，版本比較與還原以目前公開的值為準", async () => {
    await siteSettingsUseCases.updateAboutContent({ ...base, ...seo });
    await save(base);
    const { id } = await prisma.contentRevision.create({
      data: { resourceType: "about", resourceId: SINGLETON_ID, kind: "UPDATE", snapshot: { ...base, ...seo, aboutSeoTitle: "以前" } },
    });

    expect((await describeRevision("about", SINGLETON_ID, id)).changes)
      .toEqual([{ label: "SEO 標題", revision: "以前", current: "搜尋標題" }]);
    expect(await restoreRevision("about", SINGLETON_ID, id, { replaceDraft: true, draftRevision: (await draft())!.revision }))
      .toMatchObject({ fields: ["aboutSeoTitle"] });
  });

  it("還原沒有新欄位的舊紀錄時保留目前值", async () => {
    await siteSettingsUseCases.updateAboutContent({ ...base, ...seo });
    const { id } = await prisma.contentRevision.create({
      data: { resourceType: "about", resourceId: SINGLETON_ID, kind: "UPDATE", snapshot: { ...base, aboutTitle: "以前" } },
    });

    await restoreRevision("about", SINGLETON_ID, id);
    await publish();

    expect(await current()).toMatchObject({ aboutTitle: "以前", ...seo });
  });
});
