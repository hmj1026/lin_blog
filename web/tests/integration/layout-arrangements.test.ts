import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getPublicSettings } from "@/app/api/site-settings/route";
import { logger } from "@/lib/logger";
import { getEditorialHome, getHeaderNavigation } from "@/lib/server/storefront";
import { mediaReferenceRepositoryPrisma } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";
import { pageDraftUseCases } from "@/modules/page-drafts";
import { SINGLETON_ID, revisionsUseCases } from "@/modules/revisions";
import { suggestV9Homepage } from "@/modules/site-appearance/client";
import { siteAppearanceUseCases } from "./helpers/homepage";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";
import { defaultArrangement } from "@/modules/site-appearance/domain/layout-content";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();

const homepage = (patch: object = {}) => ({ ...structuredClone(DEFAULT_HOMEPAGE), ...patch });
const upload = () => prisma.upload.create({
  data: { originalName: "a.jpg", storageKey: `k-${Math.random()}`, mimeType: "image/jpeg", size: 1, visibility: "PUBLIC" },
});
const placement = (id: string) => ({ image: `/api/files/${id}`, alt: "海邊", focus: { x: 10, y: 90 } });
const save = async (content: object) => pageDraftUseCases.save(
  "homepage", { content, revision: (await pageDraftUseCases.get("homepage"))?.revision ?? 0 }, "actor",
);
const publish = async (content: object) => {
  const { revision } = await save(content);
  return pageDraftUseCases.publish("homepage", { revision }, "actor");
};
const row = () => prisma.siteAppearance.findUniqueOrThrow({ where: { key: "default" } });
const history = () => revisionsUseCases.listRevisions("homepage", SINGLETON_ID);

describe("版型編排與版面圖片（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("版型、編排與版面圖片隨草稿一次發布，儲存草稿不影響公開值", async () => {
    const { id } = await upload();
    const content = homepage({
      layout: "EDITORIAL", arrangements: { V9: defaultArrangement("V9") },
      sectionExtras: { cta: { eyebrow: "", title: "聊聊", description: "", links: [] } },
      placements: { life: placement(id) },
    });
    await save(content);
    expect(await siteAppearanceUseCases.getLayout()).toBe("CLASSIC");
    expect((await siteAppearanceUseCases.getLayoutContent()).placements).toEqual({});

    const result = await publish(content);
    expect(result.layoutChange).toEqual({ from: "CLASSIC", to: "EDITORIAL" });
    expect(result.changedFields).toEqual(expect.arrayContaining(["layout", "arrangements", "sectionExtras", "placements"]));
    expect(await siteAppearanceUseCases.getLayoutContent()).toEqual({
      layout: "EDITORIAL", arrangements: content.arrangements, sectionExtras: content.sectionExtras,
      placements: content.placements,
    });
    expect(await row()).toMatchObject({
      layoutKey: "EDITORIAL", layout: "EDITORIAL", layoutSelection: { layout: "EDITORIAL", legacy: "EDITORIAL" },
    });
    expect((await row()).homeSections).not.toContainEqual(expect.objectContaining({ key: "services" }));
  });

  it("缺少版型欄位的草稿發布後沿用公開值", async () => {
    const { id } = await upload();
    await publish(homepage({ layout: "NOTEBOOK", placements: { life: placement(id) } }));
    const result = await publish(homepage({ showAbout: true }));
    expect(result).not.toHaveProperty("layoutChange");
    expect(await siteAppearanceUseCases.getLayoutContent())
      .toMatchObject({ layout: "NOTEBOOK", placements: { life: placement(id) } });
  });

  it("舊映像改了 layoutKey 時以 layoutKey 為準；立即切換端點同步選用紀錄", async () => {
    await publish(homepage({ layout: "EDITORIAL" }));
    await prisma.siteAppearance.update({ where: { key: "default" }, data: { layoutKey: "NOTEBOOK" } });
    expect(await siteAppearanceUseCases.getLayout()).toBe("NOTEBOOK");

    await siteAppearanceUseCases.changeLayout({ layout: "CLASSIC" });
    expect((await row()).layoutSelection).toEqual({ layout: "CLASSIC", legacy: "CLASSIC" });
  });

  it("草稿帶有版型時更新選用紀錄，即使版型沒有變", async () => {
    await publish(homepage({ layout: "CLASSIC" }));
    await prisma.siteAppearance.update({ where: { key: "default" }, data: { layoutKey: "EDITORIAL" } });
    const result = await publish(homepage({ layout: "EDITORIAL" }));

    expect(result).not.toHaveProperty("layoutChange");
    expect((await row()).layoutSelection).toEqual({ layout: "EDITORIAL", legacy: "EDITORIAL" });
  });

  it("立即切換版型留下首頁變更紀錄，之後發布舊草稿須先確認", async () => {
    const { revision } = await save(homepage({ layout: "EDITORIAL" }));
    await siteAppearanceUseCases.changeLayout({ layout: "NOTEBOOK" }, { actorId: null });

    expect(await history()).toHaveLength(1);
    await expect(pageDraftUseCases.publish("homepage", { revision }, "actor")).rejects.toMatchObject({ status: 428 });
    expect(await siteAppearanceUseCases.getLayout()).toBe("NOTEBOOK");

    // 版型沒有改變時不留紀錄
    await siteAppearanceUseCases.changeLayout({ layout: "NOTEBOOK" }, { actorId: null });
    expect(await history()).toHaveLength(1);
  });

  it("V9 初始內容可發布並啟用；layoutKey 維持舊版映像認得的版型", async () => {
    await publish(homepage({ layout: "EDITORIAL" }));
    const result = await publish(suggestV9Homepage(await siteAppearanceUseCases.getHomepage()));
    expect(result.layoutChange).toEqual({ from: "EDITORIAL", to: "V9" });
    expect(await siteAppearanceUseCases.getLayout()).toBe("V9");
    expect(await row()).toMatchObject({ layoutKey: "EDITORIAL", layoutSelection: { layout: "V9", legacy: "EDITORIAL" } });
  });

  it("併入公開值後，V9 顯示服務區塊但沒有標題時不能發布", async () => {
    const suggested = suggestV9Homepage(await siteAppearanceUseCases.getHomepage());
    const untitled = { services: { ...suggested.sectionExtras!.services!, title: "" } };
    // 版型還不是 V9 時，空白的服務標題不影響發布
    await publish(homepage({ sectionExtras: untitled }));

    // 草稿只改版型，沒有標題是併入公開值之後才看得出來
    await expect(publish(homepage({ layout: "V9" }))).rejects.toMatchObject({
      status: 400, message: expect.stringContaining("標題：請填寫標題"),
    });
    expect(await siteAppearanceUseCases.getLayout()).toBe("CLASSIC");

    await publish({ ...suggested, sectionExtras: suggested.sectionExtras });
    // 版型已是 V9 時，沒帶版型的草稿也要擋
    await expect(publish(homepage({ sectionExtras: untitled }))).rejects.toMatchObject({ status: 400 });
  });

  it("不認得的版型與損壞內容用預設並記錄錯誤", async () => {
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    await prisma.siteAppearance.create({
      data: { key: "default", layoutKey: "EDITORIAL", layoutSelection: { layout: "MAGAZINE", legacy: "EDITORIAL" }, placements: "x" },
    });
    expect(await siteAppearanceUseCases.getLayoutContent()).toMatchObject({ layout: "EDITORIAL", placements: {} });
    expect(error).toHaveBeenCalledWith("appearance.stored_value_invalid", expect.objectContaining({ part: "layout" }));
    expect(error).toHaveBeenCalledWith("appearance.stored_value_invalid", expect.objectContaining({ part: "placements" }));
    error.mockRestore();
  });

  it("還原舊版本放進草稿：有版型欄位的版本帶回，沒有的維持公開值", async () => {
    const { id } = await upload();
    await publish(homepage({ layout: "EDITORIAL", placements: { life: placement(id) } }));
    const cleared = { image: "", alt: "", focus: { x: 50, y: 50 } };
    await publish(homepage({ layout: "NOTEBOOK", placements: { life: cleared } }));

    const [latest] = await history();
    const { changes } = await revisionsUseCases.describeRevision("homepage", SINGLETON_ID, latest.id);
    expect(changes.map(({ label }) => label)).toEqual(expect.arrayContaining(["版型", "版面圖片「生活靈感區塊」：圖片"]));
    expect(JSON.stringify(changes)).not.toContain("[object");
    await revisionsUseCases.restoreRevision("homepage", SINGLETON_ID, latest.id, { actorId: null });
    expect((await pageDraftUseCases.get("homepage"))?.content)
      .toMatchObject({ layout: "EDITORIAL", placements: { life: placement(id) } });

    // 版型併入草稿前的版本紀錄
    const old = await prisma.contentRevision.create({
      data: {
        resourceType: "homepage", resourceId: SINGLETON_ID, kind: "UPDATE",
        snapshot: { sections: DEFAULT_HOMEPAGE.sections, navItems: DEFAULT_HOMEPAGE.navItems },
      },
    });
    const { revision } = (await pageDraftUseCases.get("homepage"))!;
    await revisionsUseCases.restoreRevision("homepage", SINGLETON_ID, old.id, { actorId: null },
      { replaceDraft: true, draftRevision: revision });
    const draft = (await pageDraftUseCases.get("homepage"))!;
    expect(draft.content).not.toHaveProperty("layout");
    expect(draft.content).not.toHaveProperty("placements");
    await pageDraftUseCases.publish("homepage", { revision: draft.revision, confirm: old.id }, "actor");
    expect(await siteAppearanceUseCases.getLayoutContent()).toMatchObject({ layout: "NOTEBOOK", placements: { life: cleared } });
  });

  /** 依目前公開版本存草稿；回傳修訂號與讀到的公開版本號。 */
  const saveFrom = async (content: object, publicRevision: number) => (await pageDraftUseCases.save(
    "homepage", { content, revision: (await pageDraftUseCases.get("homepage"))?.revision ?? 0, publicRevision }, "actor",
  )).revision;
  const publicPlacements = async () => (await siteAppearanceUseCases.getLayoutContent()).placements;

  it("他人發布另一張圖後，依舊版本編輯的草稿經確認發布，只改自己的鍵", async () => {
    const [mine, theirs] = [await upload(), await upload()];
    const seen = await pageDraftUseCases.publicRevision("homepage");
    await saveFrom(homepage({ placements: { life: placement(mine.id) } }), seen);
    await publish(homepage({ placements: { cta: placement(theirs.id) } }));

    const revision = await saveFrom(homepage({ placements: { life: placement(mine.id) } }), seen);
    const current = await pageDraftUseCases.publicRevision("homepage");
    await expect(pageDraftUseCases.publish("homepage", { revision }, "actor")).rejects.toMatchObject({ status: 428 });
    await pageDraftUseCases.publish("homepage", { revision, confirm: current }, "actor");

    expect(await publicPlacements()).toEqual({ life: placement(mine.id), cta: placement(theirs.id) });
  });

  it("兩人改同一張圖時先提醒，確認後以後發布者為準", async () => {
    const [mine, theirs] = [await upload(), await upload()];
    const seen = await pageDraftUseCases.publicRevision("homepage");
    await publish(homepage({ placements: { life: placement(theirs.id) } }));
    const revision = await saveFrom(homepage({ placements: { life: placement(mine.id) } }), seen);
    const current = await pageDraftUseCases.publicRevision("homepage");

    await expect(pageDraftUseCases.publish("homepage", { revision }, "actor")).rejects.toMatchObject({ status: 428 });
    await pageDraftUseCases.publish("homepage", { revision, confirm: current }, "actor");

    expect(await publicPlacements()).toEqual({ life: placement(mine.id) });
  });

  it("清空圖片以空值表示；沒帶到的鍵沿用公開值，整份的舊草稿照常發布", async () => {
    const [a, b] = [await upload(), await upload()];
    await publish(homepage({
      arrangements: { V9: defaultArrangement("V9") },
      placements: { life: placement(a.id), cta: placement(b.id) },
    }));
    const cleared = { image: "", alt: "", focus: { x: 50, y: 50 } };
    await publish(homepage({ placements: { life: cleared } }));

    expect(await publicPlacements()).toEqual({ life: cleared, cta: placement(b.id) });
    expect((await siteAppearanceUseCases.getLayoutContent()).arrangements).toEqual({ V9: defaultArrangement("V9") });
  });

  it("還原舊版本移除後來新增的圖片與區塊內容", async () => {
    const [a, b] = [await upload(), await upload()];
    await publish(homepage({ placements: { life: placement(a.id) } }));
    await publish(homepage({
      placements: { cta: placement(b.id) },
      sectionExtras: { cta: { eyebrow: "", title: "後來加的", description: "", links: [] } },
    }));

    const [latest] = await history();
    await revisionsUseCases.restoreRevision("homepage", SINGLETON_ID, latest.id, { actorId: null });
    const { revision } = (await pageDraftUseCases.get("homepage"))!;
    await pageDraftUseCases.publish("homepage", { revision }, "actor");

    const content = await siteAppearanceUseCases.getLayoutContent();
    expect(content.placements.life).toEqual(placement(a.id));
    expect(content.placements.cta).toMatchObject({ image: "", alt: "" });
    expect(content.sectionExtras.cta).toMatchObject({ title: "" });
    // 還原並發布後，公開內容與該版本沒有差異
    expect((await revisionsUseCases.describeRevision("homepage", SINGLETON_ID, latest.id)).changes).toEqual([]);
  });

  it("公開值本身缺替代文字時，改別的圖片也要先處理，訊息指出是公開內容", async () => {
    const [a, b] = [await upload(), await upload()];
    await prisma.siteAppearance.create({ data: { key: "default", placements: { cta: { ...placement(a.id), alt: "" } } } });
    const revision = await saveFrom(homepage({ placements: { life: placement(b.id) } }), 0);

    await expect(pageDraftUseCases.publish("homepage", { revision }, "actor"))
      .rejects.toThrow("版面圖片「合作區塊」替代文字：請填寫替代文字（目前公開的內容");
  });

  it("發布回傳改到的圖片位置；變更紀錄用檔名指出圖片", async () => {
    const [a, b] = [await upload(), await upload()];
    await prisma.upload.update({ where: { id: b.id }, data: { originalName: "b.jpg" } });
    await publish(homepage({ placements: { life: placement(a.id) } }));
    const result = await publish(homepage({ placements: { life: placement(b.id) } }));
    expect(result.placementKeys).toEqual(["life"]);

    const [latest] = await history();
    const { changes } = await revisionsUseCases.describeRevision("homepage", SINGLETON_ID, latest.id);
    expect(changes).toContainEqual({ label: "版面圖片「生活靈感區塊」：圖片", revision: "a.jpg", current: "b.jpg" });
    expect(JSON.stringify(changes)).not.toContain("/api/files/");
  });

  it("同名的不同檔案在變更紀錄分得出來", async () => {
    const [a, b] = [await upload(), await upload()];
    await publish(homepage({ placements: { life: placement(a.id) } }));
    await publish(homepage({ placements: { life: placement(b.id) } }));
    const [latest] = await history();
    const { changes } = await revisionsUseCases.describeRevision("homepage", SINGLETON_ID, latest.id);
    expect(changes).toContainEqual({ label: "版面圖片「生活靈感區塊」：圖片", revision: "a.jpg", current: "a.jpg（重新裁切或另一個檔案）" });
  });

  it("公開回應不含未啟用版型的編排，也不含草稿的版型與圖片", async () => {
    const drafted = await upload();
    await publish(homepage({
      layout: "EDITORIAL", arrangements: { V9: defaultArrangement("V9") },
      sectionExtras: { cta: { eyebrow: "", title: "未啟用的行動呼籲", description: "", links: [] } },
    }));
    await save(homepage({ layout: "NOTEBOOK", placements: { life: placement(drafted.id) } }));

    const responses = JSON.stringify([
      await (await getPublicSettings()).json(), await getEditorialHome(), await getHeaderNavigation(),
      await siteAppearanceUseCases.getHomepage(),
    ]);
    for (const secret of ["arrangements", "forest", "未啟用的行動呼籲", "NOTEBOOK", drafted.id]) {
      expect(responses).not.toContain(secret);
    }
    expect(await siteAppearanceUseCases.getLayout()).toBe("EDITORIAL");
  });

  it("公開與草稿中的版面圖片都擋下刪除並指出位置", async () => {
    const published = await upload();
    const drafted = await upload();
    await publish(homepage({ placements: { life: placement(published.id) } }));
    await save(homepage({ placements: { "service:abc": placement(drafted.id) } }));

    expect(await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(published.id)).toMatchObject({
      ok: false,
      references: [{ resourceType: "site-appearance", field: "placements", label: "版面圖片：生活靈感區塊" }],
    });
    expect(await mediaReferenceRepositoryPrisma.softDeleteUploadIfUnreferenced(drafted.id)).toMatchObject({
      ok: false, references: [{ resourceType: "page-draft", resourceId: "homepage" }],
    });
  });

  it("發布時拒絕已刪除的版面圖片", async () => {
    const { id } = await upload();
    const { revision } = await save(homepage({ placements: { life: placement(id) } }));
    await prisma.upload.update({ where: { id }, data: { deletedAt: new Date() } });
    await expect(pageDraftUseCases.publish("homepage", { revision }, "actor")).rejects.toMatchObject({
      status: 409, message: "版面圖片「生活靈感區塊」圖片：已被刪除，請重新選圖或移除",
    });
    expect((await siteAppearanceUseCases.getLayoutContent()).placements).toEqual({});
  });
});
