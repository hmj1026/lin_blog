import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { mediaReferenceRepositoryPrisma as media } from "@/modules/media/infrastructure/prisma/media-reference.repository.prisma";
import { pageDraftUseCases } from "@/modules/page-drafts";
import { SINGLETON_ID, revisionsUseCases } from "@/modules/revisions";
import { sitePagesUseCases } from "@/modules/site-pages";
import { findServicesProblems, type ServicesPage } from "@/modules/site-pages/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const PAGE = "services";
const SEED = path.resolve(__dirname, "../../prisma/migrations/20270101120100_seed_services_draft/migration.sql");
const seed = () => prisma.$executeRawUnsafe(readFileSync(SEED, "utf8"));

const service = (id: string, patch: object = {}) => ({ id, name: `服務 ${id}`, summary: "說明", items: ["項目"], enabled: true, ...patch });
const page = (patch: object = {}) => ({
  title: "服務", concerns: [{ text: "困擾", serviceId: "a" }], services: [service("a"), service("b")], steps: [], published: true, ...patch,
});
const current = () => sitePagesUseCases.getServices();
const draft = async () => (await pageDraftUseCases.get(PAGE))?.content as ServicesPage | undefined;
const revision = async () => (await pageDraftUseCases.get(PAGE))?.revision ?? 0;
async function publish(content: object) {
  await pageDraftUseCases.save(PAGE, { content, revision: await revision() }, "actor");
  return pageDraftUseCases.publish(PAGE, { revision: await revision() }, "actor");
}
const history = () => revisionsUseCases.listRevisions(PAGE, SINGLETON_ID);

describe("服務項目頁（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  describe("初始內容", () => {
    it("建立含五項服務的草稿，訪客看不到；勾選公開後不必再修改就能發布", async () => {
      await seed();
      const content = (await draft())!;
      expect(content.services.map(({ id }) => id)).toEqual(["brand-strategy", "search-marketing", "social-content", "digital-ads", "ai-automation"]);
      expect(content).toMatchObject({ published: false, caseId: "" });
      expect(await current()).toMatchObject({ published: false, services: [] });
      expect(await sitePagesUseCases.listOpenServices()).toEqual([]);

      expect(findServicesProblems({ ...content, published: true })).toEqual([]);
      await publish({ ...content, published: true });
      expect(await sitePagesUseCases.listOpenServices()).toHaveLength(5);
    });

    it("已有草稿、已發布，或草稿發布後，都不重新建立", async () => {
      await pageDraftUseCases.save(PAGE, { content: page(), revision: 0 }, "actor");
      await seed();
      expect((await draft())?.services).toHaveLength(2);
      await publish(page());
      await seed();
      expect(await draft()).toBeUndefined();
    });
  });

  it("儲存草稿不改變公開內容；發布後生效並留下可還原的版本", async () => {
    await pageDraftUseCases.save(PAGE, { content: page(), revision: 0 }, "actor");
    expect(await current()).toMatchObject({ published: false, services: [] });
    expect(await history()).toHaveLength(0);

    const { changedFields } = await pageDraftUseCases.publish(PAGE, { revision: await revision() }, "actor");
    expect(changedFields).toEqual(["title", "concerns", "services", "published"]);
    expect(await current()).toMatchObject(page());
    expect(await draft()).toBeUndefined();
    expect(await history()).toHaveLength(1);
  });

  it("困擾指向下架的服務或沒有上架的服務時拒絕發布，公開內容與草稿都保留", async () => {
    await publish(page());
    const offline = page({ services: [service("a", { enabled: false }), service("b")] });
    await expect(publish(offline)).rejects.toMatchObject({ status: 400, message: expect.stringContaining("第 1 個困擾") });
    expect(await draft()).toMatchObject(offline);
    const empty = page({ concerns: [], services: [service("a", { enabled: false }), service("b", { enabled: false })] });
    await expect(publish(empty)).rejects.toMatchObject({ status: 400, message: expect.stringContaining("沒有上架中的服務") });
    expect(await current()).toMatchObject(page());
  });

  it("下架的服務保留資料、不提供詢問，可以重新上架", async () => {
    await publish(page());
    await publish(page({ services: [service("a"), service("b", { enabled: false })] }));
    expect(await sitePagesUseCases.listOpenServices()).toEqual([{ id: "a", name: "服務 a" }]);
    expect((await current()).services[1]).toEqual(service("b", { enabled: false }));
    await publish(page());
    expect((await sitePagesUseCases.listOpenServices()).map(({ id }) => id)).toEqual(["a", "b"]);
  });

  it("還原沒有新服務的舊版本後發布，新服務仍保留識別碼並改為下架", async () => {
    await publish(page());
    await publish(page({ title: "新標題", services: [service("a"), service("b"), service("c")] }));
    const [latest] = await history();
    const detail = await revisionsUseCases.describeRevision(PAGE, SINGLETON_ID, latest.id);
    expect(detail.changes).toContainEqual({ label: "標題", revision: "服務", current: "新標題" });
    expect(detail.changes).toContainEqual({ label: "服務順序", revision: "服務 a、服務 b", current: "服務 a、服務 b、服務 c" });

    await revisionsUseCases.restoreRevision(PAGE, SINGLETON_ID, latest.id, { actorId: "actor" });
    await pageDraftUseCases.publish(PAGE, { revision: await revision() }, "actor");
    const { title, services } = await current();
    expect(title).toBe("服務");
    expect(services.map(({ id, enabled }) => [id, enabled])).toEqual([["a", true], ["b", true], ["c", false]]);
  });

  it("分享圖片在草稿與公開內容中都受保護，並指出是服務項目頁", async () => {
    const { id } = await prisma.upload.create({ data: { originalName: "圖.png", storageKey: "s.png", mimeType: "image/png", size: 1 } });
    const content = page({ ogImage: `/api/files/${id}` });
    await pageDraftUseCases.save(PAGE, { content, revision: 0 }, "actor");
    expect((await media.listStructuredReferences(id)).map(({ label }) => label)).toEqual(["服務項目草稿內容"]);
    await publish(content);
    expect(await media.softDeleteUploadIfUnreferenced(id)).toMatchObject({
      ok: false, references: [expect.objectContaining({ resourceId: PAGE, field: "ogImage", label: "服務項目分享圖片" })],
    });
  });
});
