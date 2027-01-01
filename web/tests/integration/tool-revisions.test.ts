import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { revisionsUseCases } from "@/modules/revisions";
import { toolDraftUseCases, toolsUseCases } from "@/modules/tools";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const db = createTestPrismaClient();
const by = { actorId: "actor" };
const content = (name: string) => ({ name, summary: "解決問題", whenToUse: "需要時", next: { type: "none" as const }, seoTitle: "", seoDescription: "", ogImage: "", items: [{ id: "one", text: "檢查項目", important: true }] });
const payload = (slug: string, name: string) => ({ slug, kind: "CHECKLIST" as const, calculatorKey: null, content: content(name) });
const row = (id: string) => db.tool.findUniqueOrThrow({ where: { id } });
const create = (slug = "original", name = "原內容") => toolsUseCases.create(payload(slug, name));
const save = async (id: string, slug: string, name: string, revision = 0, publicRevision?: number) => toolDraftUseCases.save(id, {
  content: payload(slug, name), revision, publicRevision: publicRevision ?? await toolDraftUseCases.publicRevision(id),
}, null);
const publish = async (id: string, revision = 0) => toolDraftUseCases.publish(id, { revision, publicRevision: await toolDraftUseCases.publicRevision(id) }, null);
const newest = async (id: string) => (await revisionsUseCases.listRevisions("tool", id))[0];
const restore = (id: string, revisionId: number, options = {}) => revisionsUseCases.restoreRevision("tool", id, revisionId, by, options);

describe("工具變更紀錄與還原（資料庫）", () => {
  beforeEach(() => truncateAll(db));
  afterAll(() => db.$disconnect());

  it("未上架直接儲存時保存原版本，列出並比較後可直接還原", async () => {
    const { id } = await create();
    await save(id, "changed", "新內容");
    const versions = await revisionsUseCases.listRevisions("tool", id);
    expect(versions).toHaveLength(1);
    expect(await db.contentRevision.findUniqueOrThrow({ where: { id: versions[0].id } })).toMatchObject({
      resourceType: "tool", resourceId: id, snapshot: { slug: "original", content: content("原內容") },
    });
    const detail = await revisionsUseCases.describeRevision("tool", id, versions[0].id);
    expect(detail.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "網址代稱", revision: "original", current: "changed" }),
      expect.objectContaining({ label: expect.stringMatching(/[\u4e00-\u9fff]/), revision: expect.stringContaining("原內容"), current: expect.stringContaining("新內容") }),
    ]));
    await restore(id, versions[0].id);
    expect(await row(id)).toMatchObject({ slug: "original", published: false, content: content("原內容") });
    expect(await db.toolDraft.findUnique({ where: { toolId: id } })).toBeNull();
  });

  it("未上架儲存帶入過期公開版本時要求確認，不覆蓋他人修改", async () => {
    const { id } = await create();
    const seen = await toolDraftUseCases.publicRevision(id);
    await save(id, "original", "他人修改", 0, seen);
    const latest = await toolDraftUseCases.publicRevision(id);
    expect(latest).not.toBe(seen);
    const before = await row(id);
    const versions = await revisionsUseCases.listRevisions("tool", id);
    await expect(save(id, "original", "過期修改", 0, seen)).rejects.toMatchObject({ status: 428, publicRevision: latest });
    expect(await row(id)).toEqual(before);
    expect(await revisionsUseCases.listRevisions("tool", id)).toEqual(versions);
  });

  it("已上架還原只進草稿，發布後才變更公開內容並保存還原種類", async () => {
    const { id } = await create();
    await publish(id);
    const draft = await save(id, "changed", "新內容");
    await publish(id, draft.revision);
    const version = await newest(id);
    const before = await row(id);
    await restore(id, version.id);
    expect(await row(id)).toEqual(before);
    expect(await toolDraftUseCases.get(id)).toMatchObject({ content: payload("original", "原內容") });
    expect((await newest(id)).id).toBe(version.id);
    const restored = await toolDraftUseCases.get(id);
    await publish(id, restored!.revision);
    expect(await row(id)).toMatchObject({ slug: "original", published: true, content: content("原內容") });
    expect(await newest(id)).toMatchObject({ kind: "RESTORE" });
  });

  it("已有草稿時以草稿比較，同意且修訂號正確才取代", async () => {
    const { id } = await create();
    await publish(id);
    const first = await save(id, "changed", "公開的新內容");
    await publish(id, first.revision);
    const version = await newest(id);
    const editing = await save(id, "editing", "編輯中");
    const before = await row(id);
    const detail = await revisionsUseCases.describeRevision("tool", id, version.id);
    expect(detail.changes).toEqual(expect.arrayContaining([expect.objectContaining({ label: "網址代稱", revision: "original", current: "editing" })]));
    await expect(restore(id, version.id, { draftRevision: editing.revision })).rejects.toMatchObject({ status: 428 });
    await expect(restore(id, version.id, { replaceDraft: true, draftRevision: editing.revision - 1 })).rejects.toMatchObject({ status: 412 });
    await expect(restore(id, version.id, { replaceDraft: true })).rejects.toMatchObject({ status: 412 });
    expect(await toolDraftUseCases.get(id)).toMatchObject({ content: payload("editing", "編輯中") });
    await restore(id, version.id, { replaceDraft: true, draftRevision: editing.revision });
    expect(await toolDraftUseCases.get(id)).toMatchObject({ content: payload("original", "原內容") });
    expect(await row(id)).toEqual(before);
  });

  it("還原的代稱已被其他工具使用時顯示衝突且不改變工具", async () => {
    const { id } = await create();
    await save(id, "changed", "新內容");
    const version = await newest(id);
    await create("original", "其他工具");
    const before = await row(id);
    await expect(restore(id, version.id)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("網址代稱「original」已被其他項目") });
    expect(await row(id)).toEqual(before);
  });

  it("已刪除的工具不可還原", async () => {
    const { id } = await create();
    await save(id, "changed", "新內容");
    const version = await newest(id);
    await toolsUseCases.remove(id);
    const before = await row(id);
    await expect(restore(id, version.id)).rejects.toThrow("請先復原項目");
    expect(await row(id)).toEqual(before);
  });

  it.each([
  {
    kind: "CHECKLIST" as const, calculatorKey: null,
    before: { ...content("原名稱"), items: [{ id: "one", text: "原清單項目", important: true }] },
    after: { ...content("新名稱"), items: [{ id: "one", text: "新清單項目", important: false }] },
    values: ["原名稱", "新名稱", "原清單項目", "新清單項目"], labels: [/名稱/, /清單|項目/],
  },
  {
    kind: "PROMPTS" as const, calculatorKey: null,
    before: { ...content("指令工具"), prompts: [{ id: "one", title: "原標題", when: "原時機", text: "原指令" }] },
    after: { ...content("指令工具"), prompts: [{ id: "one", title: "新標題", when: "新時機", text: "新指令" }] },
    values: ["原標題", "新標題", "原時機", "新時機", "原指令", "新指令"], labels: [/標題/, /時機/, /指令/],
  },
  {
    kind: "CALCULATOR" as const, calculatorKey: "ad-budget",
    before: { ...content("預算工具"), defaults: { deals: 20 } },
    after: { ...content("預算工具"), defaults: { deals: 30 } },
    values: ["20", "30"], labels: [/每月想成交幾筆/],
  },
])("$kind 變更紀錄以中文逐項顯示內容", async ({ kind, calculatorKey, before, after, values, labels }) => {
  const input = { slug: "readable", kind, calculatorKey, content: before };
  const tool = kind === "CALCULATOR" ? await toolsUseCases.createCalculatorForImport(input) : await toolsUseCases.create(input);
  await toolDraftUseCases.save(tool.id, {
    content: { ...input, content: after }, revision: 0, publicRevision: await toolDraftUseCases.publicRevision(tool.id),
  }, null);
  const version = await newest(tool.id);
  const detail = await revisionsUseCases.describeRevision("tool", tool.id, version.id);
  const shown = detail.changes.map(({ label, revision, current }) => `${label}：${revision} ${current}`).join("\n");
  for (const value of values) expect(shown).toContain(value);
  for (const label of labels) expect(shown).toMatch(label);
  expect(shown).not.toMatch(/[{}]|"(?:name|items|prompts|defaults|deals|title|when|text|important|id)"\s*:/);
});
});

describe("工具後台寫入限制（資料庫）", () => {
  beforeEach(() => truncateAll(db));
  afterAll(() => db.$disconnect());

it("互動工具不可從後台建立或刪除，類型不可變更", async () => {
  const common = content("互動工具");
  const calculator = { slug: "calculator", kind: "CALCULATOR" as const, calculatorKey: "ad-budget", content: { ...common, defaults: {} } };
  await expect(toolsUseCases.create(calculator)).rejects.toMatchObject({ status: 400 });
  const created = await toolsUseCases.createCalculatorForImport(calculator);
  await expect(toolsUseCases.remove(created.id)).rejects.toMatchObject({ status: 400 });
  await expect(toolDraftUseCases.save(created.id, { content: payload("calculator", "清單"), revision: 0, publicRevision: 0 }, null)).rejects.toMatchObject({ status: 400 });
});

it("儲存與發布的修訂號和公開版本衝突", async () => {
  const tool = await create("conflict");
  const initial = await toolDraftUseCases.publicRevision(tool.id);
  await save(tool.id, "conflict", "新版", 0, initial);
  const latest = await toolDraftUseCases.publicRevision(tool.id);
  await expect(toolDraftUseCases.publish(tool.id, { revision: 0, publicRevision: initial }, null)).rejects.toMatchObject({ status: 428, publicRevision: latest });
  await expect(toolDraftUseCases.publish(tool.id, { revision: 1, publicRevision: latest }, null)).rejects.toMatchObject({ status: 412 });
  await toolDraftUseCases.publish(tool.id, { revision: 0, publicRevision: initial, confirm: latest }, null);
  const draft = await save(tool.id, "conflict", "草稿");
  await expect(toolDraftUseCases.save(tool.id, { content: payload("conflict", "過期草稿"), revision: 0, publicRevision: latest }, null)).rejects.toMatchObject({ status: 412 });
  expect(draft.revision).toBeGreaterThan(0);
});

});
