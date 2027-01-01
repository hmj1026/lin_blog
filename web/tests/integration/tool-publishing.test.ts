import { afterAll, beforeEach, expect, it } from "vitest";
import { ApiException } from "@/lib/errors";
import * as toolsModule from "@/modules/tools";
import { lockMediaReferencesExclusive } from "@/lib/media-reference-lock";
import { getSiteUrl } from "@/lib/utils/url";
import { toolDraftUseCases, toolsUseCases } from "@/modules/tools";
import { createTestPrismaClient, truncateAll, waitUntilBlocked } from "./helpers/db";

const db = createTestPrismaClient();
beforeEach(() => truncateAll(db));
afterAll(() => db.$disconnect());

const common = { name: "公開工具", summary: "解決問題", whenToUse: "需要時", next: { type: "none" as const }, seoTitle: "", seoDescription: "", ogImage: "" };
const checklist = { ...common, items: [{ id: "one", text: "檢查項目", important: true }] };
const payload = (slug: string) => ({ slug, kind: "CHECKLIST" as const, calculatorKey: null, content: checklist });
const create = (slug = "original") => toolsUseCases.create(payload(slug));
const row = (id: string) => db.tool.findUniqueOrThrow({ where: { id } });
const revisions = (id: string) => db.contentRevision.findMany({ where: { resourceType: "tool", resourceId: id }, orderBy: { id: "asc" } });
const save = async (id: string, slug = "original", revision = 0, publicRevision?: number) => toolDraftUseCases.save(id, {
  content: { ...payload(slug), content: { ...checklist, name: "修改後" } }, revision,
  publicRevision: publicRevision ?? await toolDraftUseCases.publicRevision(id),
}, null);
const publish = async (id: string, revision = 0, confirm?: number) => toolDraftUseCases.publish(id, { revision, confirm, publicRevision: await toolDraftUseCases.publicRevision(id) }, null);
const listed = async (slug = "original") => {
  const tool = await create(slug);
  await publish(tool.id);
  return tool.id;
};

it.each([
  ["CHECKLIST", { ...common, items: [] }],
  ["PROMPTS", { ...common, prompts: [] }],
  ["ARTICLE", { ...common, html: "" }],
  ["DOWNLOAD", { ...common, text: "", url: "" }],
] as const)("一般建立可建立%s", async (kind, content) => {
  const tool = await toolsUseCases.create({ slug: kind.toLowerCase(), kind, calculatorKey: null, content });
  expect(await row(tool.id)).toMatchObject({ kind, published: false, content });
});

it("一般建立拒絕互動工具，匯入只接受已登錄的試算器代號", async () => {
  const calculator = { slug: "budget", kind: "CALCULATOR" as const, calculatorKey: "ad-budget", content: { ...common, defaults: {} } };
  await expect(toolsUseCases.create(calculator)).rejects.toBeDefined();
  await expect(toolsUseCases.createCalculatorForImport({ ...calculator, calculatorKey: "unknown" })).rejects.toBeDefined();
  const created = await toolsUseCases.createCalculatorForImport(calculator);
  expect(await row(created.id)).toMatchObject({ kind: "CALCULATOR", calculatorKey: "ad-budget", published: false });
  expect(await db.tool.count()).toBe(1);
});

it("後台列表與單筆包含未發布變更，未知類型及試算器代號不使列表失敗", async () => {
  const id = await listed();
  await save(id);
  await db.tool.create({ data: { slug: "future", kind: "FUTURE", content: {} } });
  await db.tool.create({ data: { slug: "unknown-calculator", kind: "CALCULATOR", calculatorKey: "future", content: {} } });
  const result = await toolsUseCases.listAdmin();
  expect(result).toEqual(expect.arrayContaining([expect.objectContaining({ id, hasPendingChanges: true }), expect.objectContaining({ slug: "future" }), expect.objectContaining({ slug: "unknown-calculator" })]));
  expect(await toolsUseCases.getAdmin(id)).toMatchObject({ id, hasPendingChanges: true });
  expect(await toolDraftUseCases.get(id)).toMatchObject({ content: { slug: "original", content: { name: "修改後" } } });
});

it.each([false, true])("儲存只寫草稿，捨棄不影響工具資料（已上架：%s）", async (published) => {
  const id = published ? await listed() : (await create()).id;
  const before = await row(id);
  const draft = await save(id, "new-slug");
  expect(await row(id)).toEqual(before);
  expect(await db.toolDraft.count()).toBe(1);
  await toolDraftUseCases.discard(id, { revision: draft.revision });
  expect(await row(id)).toEqual(before);
  expect(await toolDraftUseCases.get(id)).toBeNull();
});

it("連續自動儲存不增加版本，也不寫入舊代稱", async () => {
  const id = await listed("a");
  const versions = await revisions(id);
  let draft = await save(id, "typing");
  draft = await save(id, "typing-more", draft.revision);
  await save(id, "b", draft.revision);
  expect(await revisions(id)).toEqual(versions);
  expect(await db.toolSlugHistory.count()).toBe(0);
});

it("未上架工具儲存不影響別人的舊代稱", async () => {
  const owner = await listed("old");
  const moved = await save(owner, "current");
  await publish(owner, moved.revision);
  const { id } = await create("second");
  await save(id, "old");
  expect(await toolsModule.toolPublicQueries.listFormerSlugs()).toEqual([{ slug: "old", tool: { slug: "current" } }]);
});

it("兩個分頁編輯未上架工具，後儲存的收到 412", async () => {
  const { id } = await create();
  await save(id);
  await expect(save(id)).rejects.toMatchObject({ status: 412 });
});

it("後台列表與單筆有草稿時顯示草稿內容，公開代稱另列", async () => {
  const id = await listed();
  await save(id, "draft-slug");
  const expected = { id, slug: "draft-slug", publicSlug: "original", content: { name: "修改後" }, hasPendingChanges: true };
  expect(await toolsUseCases.getAdmin(id)).toMatchObject(expected);
  expect(await toolsUseCases.listAdmin()).toMatchObject([expected]);
});

it("建立時檢查代稱格式", async () => {
  await expect(create("Bad Slug")).rejects.toMatchObject({ status: 400, field: "slug" });
  expect(await db.tool.count()).toBe(0);
});

it("發布在同一交易保留舊版本與舊代稱並刪除草稿，首次上架時間不變", async () => {
  const id = await listed();
  const before = await row(id);
  const draft = await save(id, "renamed");
  await publish(id, draft.revision);
  expect(await row(id)).toMatchObject({ slug: "renamed", published: true, publishedAt: before.publishedAt, content: { name: "修改後" } });
  expect(await revisions(id)).toEqual(expect.arrayContaining([expect.objectContaining({ resourceType: "tool", snapshot: expect.objectContaining({ slug: "original", content: expect.objectContaining({ name: "公開工具" }) }) })]));
  expect(await db.toolSlugHistory.findUnique({ where: { slug: "original" } })).toMatchObject({ toolId: id });
  expect(await db.toolDraft.findUnique({ where: { toolId: id } })).toBeNull();
});

it("上架檢查失敗時公開內容、版本、舊代稱與草稿都不變", async () => {
  const id = await listed();
  const draft = await toolDraftUseCases.save(id, { content: { ...payload("new"), content: { ...checklist, name: "" } }, revision: 0, publicRevision: await toolDraftUseCases.publicRevision(id) }, null);
  const before = await row(id);
  const versions = await revisions(id);
  const history = await db.toolSlugHistory.findMany();
  const saved = await db.toolDraft.findUnique({ where: { toolId: id } });
  await expect(publish(id, draft.revision)).rejects.toMatchObject({ status: 400 });
  expect(await row(id)).toEqual(before);
  expect(await revisions(id)).toEqual(versions);
  expect(await db.toolSlugHistory.findMany()).toEqual(history);
  expect(await db.toolDraft.findUnique({ where: { toolId: id } })).toEqual(saved);
});

it("修訂號過期回 412；公開版本變更回 428，確認最新版本後才能發布", async () => {
  const id = await listed();
  const first = await save(id);
  const second = await save(id, "original", first.revision);
  await expect(publish(id, first.revision)).rejects.toMatchObject({ status: 412 });
  await expect(toolDraftUseCases.discard(id, { revision: first.revision })).rejects.toMatchObject({ status: 412 });
  await db.contentRevision.create({ data: { resourceType: "tool", resourceId: id, kind: "UPDATE", snapshot: {} } });
  const latest = await toolDraftUseCases.publicRevision(id);
  await expect(publish(id, second.revision)).rejects.toMatchObject({ status: 428, publicRevision: latest });
  await publish(id, second.revision, latest);
  expect((await row(id)).content).toMatchObject({ name: "修改後" });
});

it("同時發布同一草稿只有一人成功", async () => {
  const id = await listed();
  const draft = await save(id);
  const beforeCount = (await revisions(id)).length;
  let pending: Promise<PromiseSettledResult<unknown>[]> | undefined;
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Tool" WHERE "id" = ${id} FOR UPDATE`;
    pending = Promise.allSettled([publish(id, draft.revision), publish(id, draft.revision)]);
    await waitUntilBlocked(tx, 2);
  });
  const results = await pending!;
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results.filter((result) => result.status === "rejected")).toMatchObject([{ reason: { status: 412 } }]);
  expect(await revisions(id)).toHaveLength(beforeCount + 1);
});

it("互動工具不可刪除，其他工具只軟刪除且代稱仍受唯一限制", async () => {
  const calculator = await toolsUseCases.createCalculatorForImport({ slug: "budget", kind: "CALCULATOR", calculatorKey: "ad-budget", content: { ...common, defaults: {} } });
  await expect(toolsUseCases.remove(calculator.id)).rejects.toBeDefined();
  const { id } = await create();
  await toolsUseCases.remove(id);
  expect((await row(id)).deletedAt).toBeInstanceOf(Date);
  await expect(create()).rejects.toMatchObject({ status: 409 });
  expect((await row(calculator.id)).deletedAt).toBeNull();
});

it("代稱重複與競爭只允許一筆成功", async () => {
  const [a, b] = await Promise.all([listed("a"), listed("b")]);
  const [da, dbDraft] = await Promise.all([save(a, "shared"), save(b, "shared")]);
  const results = await Promise.allSettled([publish(a, da.revision), publish(b, dbDraft.revision)]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results.filter((result) => result.status === "rejected")).toMatchObject([{ reason: { status: 400, problems: [{ field: "slug" }] } }]);
  expect(await db.tool.count({ where: { slug: "shared" } })).toBe(1);
  await expect(create("shared")).rejects.toMatchObject({ status: 409 });
});

it("建立取用別人的舊代稱不移除轉址，上架時才移除", async () => {
  const owner = await listed("old");
  const moved = await save(owner, "current");
  await publish(owner, moved.revision);
  const { id } = await create("old");
  expect(await db.toolSlugHistory.findUnique({ where: { slug: "old" } })).toMatchObject({ toolId: owner });
  await publish(id);
  expect(await db.toolSlugHistory.findUnique({ where: { slug: "old" } })).toBeNull();
});

it.each([
  [true, "工具已被下架"],
  [false, "工具已被上架"],
])("畫面以為上架狀態是 %s 而實際相反時拒絕發布", async (expected, message) => {
  const id = await listed();
  const draft = await save(id);
  if (expected) await toolsUseCases.unpublish(id);
  const before = await row(id);
  const publicRevision = await toolDraftUseCases.publicRevision(id);
  await expect(toolDraftUseCases.publish(id, { revision: draft.revision, publicRevision, published: expected === before.published ? !expected : expected }, null))
    .rejects.toMatchObject({ status: 412, code: "PUBLISH_STATE_CHANGED", message: expect.stringContaining(message) });
  expect(await row(id)).toEqual(before);
  expect(await toolDraftUseCases.get(id)).not.toBeNull();
});

it.each(["相對路徑", "完整網址"])("下載連結以%s指向已刪除的本站檔案時拒絕儲存", async (form) => {
  const image = await db.upload.create({ data: { originalName: "表.png", storageKey: "download.png", mimeType: "image/png", size: 1, deletedAt: new Date() } });
  const path = `/api/files/${image.id}`;
  const content = { ...common, text: "說明", url: form === "相對路徑" ? path : `${getSiteUrl()}${path}` };
  const download = { slug: "download", kind: "DOWNLOAD" as const, calculatorKey: null, content: { ...content, url: "" } };
  const { id } = await toolsUseCases.create(download);
  await expect(toolDraftUseCases.save(id, {
    content: { ...download, content }, revision: 0, publicRevision: await toolDraftUseCases.publicRevision(id),
  }, null)).rejects.toMatchObject({ status: 409, code: "MEDIA_DELETED", field: "url" });
});

it("改回自己的舊代稱不自轉，新工具上架取用別人的舊代稱會移除舊紀錄", async () => {
  const id = await listed("a");
  let draft = await save(id, "b");
  await publish(id, draft.revision);
  draft = await save(id, "a");
  await publish(id, draft.revision);
  expect(await db.toolSlugHistory.findUnique({ where: { slug: "a" } })).toBeNull();
  expect(await db.toolSlugHistory.findUnique({ where: { slug: "b" } })).toMatchObject({ toolId: id });
  await publish((await create("b")).id);
  expect(await db.toolSlugHistory.findUnique({ where: { slug: "b" } })).toBeNull();
});

it("圖文說明儲存時依文章一般模式消毒", async () => {
  const tool = await toolsUseCases.create({ slug: "article", kind: "ARTICLE", calculatorKey: null, content: { ...common, html: '<p>內容</p><script>alert(1)</script>' } });
  expect((await row(tool.id)).content).toMatchObject({ html: "<p>內容</p>" });
});


it("發布時取用其他工具的舊代稱，會移除原本的轉址", async () => {
  const first = await listed("old");
  const renamed = await save(first, "current");
  await publish(first, renamed.revision);
  const second = await listed("second");
  const claimed = await save(second, "old");
  await publish(second, claimed.revision);
  expect(await db.toolSlugHistory.findUnique({ where: { slug: "old" } })).toBeNull();
  expect(await row(second)).toMatchObject({ slug: "old" });
});

it("上架後儲存圖文說明的草稿也會消毒，不改動公開內容", async () => {
  const article = { slug: "article", kind: "ARTICLE" as const, calculatorKey: null, content: { ...common, html: "<p>公開</p>" } };
  const { id } = await toolsUseCases.create(article);
  await publish(id);
  const before = await row(id);
  await toolDraftUseCases.save(id, { content: { ...article, content: { ...article.content, html: '<p>修改</p><script>alert(1)</script>' } }, revision: 0, publicRevision: await toolDraftUseCases.publicRevision(id) }, null);
  expect(await row(id)).toEqual(before);
  expect(await toolDraftUseCases.get(id)).toMatchObject({ content: { content: { html: "<p>修改</p>" } } });
});

it("儲存等待媒體鎖後重新檢查引用，媒體已刪除時不寫入草稿", async () => {
  const id = await listed();
  const image = await db.upload.create({ data: { originalName: "圖片.png", storageKey: "tool.png", mimeType: "image/png", size: 1 } });
  const before = await row(id);
  let attempt: Promise<PromiseSettledResult<unknown>[]> | undefined;
  await db.$transaction(async (tx) => {
    await lockMediaReferencesExclusive(tx);
    attempt = Promise.allSettled([toolDraftUseCases.save(id, {
      content: { ...payload("original"), content: { ...checklist, ogImage: `/api/files/${image.id}` } },
      revision: 0, publicRevision: await toolDraftUseCases.publicRevision(id),
    }, null)]);
    await waitUntilBlocked(tx);
    await tx.upload.update({ where: { id: image.id }, data: { deletedAt: new Date() } });
  });
  // field 讓畫面把錯誤標在引用圖片的欄位
  expect((await attempt!)[0]).toMatchObject({ status: "rejected", reason: { status: 409, code: "MEDIA_DELETED", field: expect.stringMatching(/^(ogImage|html)$/) } });
  expect(await row(id)).toEqual(before);
  expect(await toolDraftUseCases.get(id)).toBeNull();
});


it("下架後改代稱再上架，只有曾公開的代稱轉向新代稱", async () => {
  const id = await listed("a");
  await toolsUseCases.unpublish(id);
  expect(await toolsModule.toolPublicQueries.getBySlug("a")).toBeNull();
  expect(await toolsModule.toolPublicQueries.listFormerSlugs()).toEqual([]);
  const typing = await save(id, "typing");
  const draft = await save(id, "b", typing.revision);
  await publish(id, draft.revision);
  expect(await toolsModule.toolPublicQueries.listFormerSlugs()).toEqual([{ slug: "a", tool: { slug: "b" } }]);
  expect(await db.toolSlugHistory.findMany()).toMatchObject([{ slug: "a", toolId: id }]);
});

it("建立時代稱重複的訊息不要求還原", async () => {
  await create("taken");
  const error = await create("taken").catch((reason: unknown) => reason);
  expect(error).toMatchObject({ status: 409, message: expect.stringContaining("網址代稱「taken」已被其他項目（含已刪除的項目）使用") });
  expect((error as Error).message).not.toContain("再還原");
});

it.each(["公開工具", ""])("代稱重複在上架時指出欄位（名稱：%s）", async (name) => {
  await create("taken");
  const id = await listed("other");
  const draft = await toolDraftUseCases.save(id, {
    content: { ...payload("taken"), content: { ...checklist, name } }, revision: 0,
    publicRevision: await toolDraftUseCases.publicRevision(id),
  }, null);
  await expect(publish(id, draft.revision)).rejects.toMatchObject({
    status: 400,
    problems: expect.arrayContaining([{ field: "slug", message: expect.stringContaining("網址代稱「taken」已被其他項目（含已刪除的項目）使用") }]),
  });
  expect(await row(id)).toMatchObject({ slug: "other" });
});

it("上架檢查失敗會匯出並拋出帶欄位問題的專用錯誤", async () => {
  const { id } = await toolsUseCases.create({ ...payload("invalid"), content: { ...checklist, name: "", summary: "" } });
  const error = await publish(id).catch((reason: unknown) => reason);
  const ToolPublishError = (toolsModule as Record<string, unknown>).ToolPublishError;
  expect(typeof ToolPublishError).toBe("function");
  expect(error).toBeInstanceOf(ToolPublishError as typeof ApiException);
  expect(error).toBeInstanceOf(ApiException);
  expect(error).toMatchObject({ status: 400, problems: expect.arrayContaining([
    { field: "name", message: expect.any(String) },
    { field: "summary", message: expect.any(String) },
  ]) });
});


it("未上架儲存和沒有草稿的發布必須提供公開版本", async () => {
  const { id } = await create();
  await expect(toolDraftUseCases.save(id, { content: payload("original"), revision: 0 }, null)).rejects.toMatchObject({ status: 400 });
  await expect(toolDraftUseCases.publish(id, { revision: 0 }, null)).rejects.toMatchObject({ status: 400 });
  expect(await row(id)).toMatchObject({ published: false, content: checklist });
});

it("沒有草稿且公開版本過期時拒絕上架，確認版本號也不能略過", async () => {
  const { id } = await create();
  const seen = await toolDraftUseCases.publicRevision(id);
  const draft = await save(id);
  await publish(id, draft.revision);
  await toolsUseCases.unpublish(id);
  const latest = await toolDraftUseCases.publicRevision(id);
  expect(latest).not.toBe(seen);
  // 舊分頁沒看過目前的內容：只能載入最新，不可直接上架
  await expect(toolDraftUseCases.publish(id, { revision: 0, publicRevision: seen, confirm: latest }, null))
    .rejects.toMatchObject({ status: 412, message: expect.stringContaining("載入最新") });
  expect((await row(id)).published).toBe(false);
  await toolDraftUseCases.publish(id, { revision: 0, publicRevision: latest }, null);
  expect((await row(id)).published).toBe(true);
});

it("編輯期間他人發布後，以舊公開版本儲存的草稿發布時須確認", async () => {
  const id = await listed();
  const seen = await toolDraftUseCases.publicRevision(id);
  const otherDraft = await save(id, "other", 0, seen);
  await publish(id, otherDraft.revision);
  const latest = await toolDraftUseCases.publicRevision(id);
  expect(latest).not.toBe(seen);

  const draft = await save(id, "mine", 0, seen);
  expect(draft.baseRevision).toBe(seen);
  await expect(publish(id, draft.revision)).rejects.toMatchObject({ status: 428, publicRevision: latest });
  expect(await row(id)).toMatchObject({ published: true, slug: "other" });
  expect(await toolDraftUseCases.get(id)).toMatchObject({ content: { slug: "mine" } });
});

it("已上架且沒有草稿時儲存必須提供公開版本", async () => {
  const id = await listed();
  const before = await row(id);
  await expect(toolDraftUseCases.save(id, { content: payload("original"), revision: 0 }, null)).rejects.toMatchObject({ status: 400 });
  expect(await toolDraftUseCases.get(id)).toBeNull();
  expect(await row(id)).toEqual(before);
});

it("下架只改公開狀態：保留草稿，代稱、內容、版本與舊代稱都不變", async () => {
  const id = await listed();
  await save(id, "draft-slug");
  const before = await row(id);
  const draft = await toolDraftUseCases.get(id);
  const versions = await revisions(id);
  await toolsUseCases.unpublish(id);
  await toolsUseCases.unpublish(id);
  expect(await row(id)).toEqual({ ...before, published: false, updatedAt: expect.any(Date) });
  expect(await toolDraftUseCases.get(id)).toEqual(draft);
  expect(await revisions(id)).toEqual(versions);
  expect(await db.toolSlugHistory.count()).toBe(0);
});

it("草稿無效、圖片已刪除、代稱被占用時仍可下架", async () => {
  const id = await listed();
  await create("occupied");
  const image = await db.upload.create({ data: { originalName: "圖片.png", storageKey: "withdraw.png", mimeType: "image/png", size: 1, deletedAt: new Date() } });
  const invalid = { slug: "occupied", kind: "CALCULATOR", calculatorKey: "future", content: { ...common, ogImage: `/api/files/${image.id}` } };
  await db.toolDraft.create({ data: { toolId: id, content: invalid, baseRevision: 0 } });
  await toolsUseCases.unpublish(id);
  expect(await row(id)).toMatchObject({ published: false, slug: "original" });
  expect(await db.toolDraft.findUnique({ where: { toolId: id } })).toMatchObject({ content: invalid });
});

it("從未公開過的代稱不留下轉址", async () => {
  const { id } = await create("first");
  const draft = await save(id, "second");
  await publish(id, draft.revision);
  expect(await db.toolSlugHistory.count()).toBe(0);
});

it("重複試算器代號與重複代稱顯示不同的中文訊息", async () => {
  const input = { slug: "calculator", kind: "CALCULATOR" as const, calculatorKey: "ad-budget", content: { ...common, defaults: {} } };
  await toolsUseCases.createCalculatorForImport(input);
  const keyError = await toolsUseCases.createCalculatorForImport({ ...input, slug: "another" }).catch((error: unknown) => error);
  const slugError = await create("calculator").catch((error: unknown) => error);
  expect(keyError).toMatchObject({ status: 409, message: expect.stringMatching(/試算器/) });
  expect(slugError).toMatchObject({ status: 409, message: expect.stringMatching(/代稱/) });
  expect((keyError as Error).message).not.toBe((slugError as Error).message);
});

it.each(["建立", "儲存"] as const)("%s驗證錯誤提供第一個中文訊息與欄位路徑", async (operation) => {
  const invalid = { ...payload("original"), content: { ...checklist, name: "字".repeat(81) } };
  const id = operation === "儲存" ? (await create()).id : "";
  const attempt = operation === "建立" ? toolsUseCases.create(invalid) : toolDraftUseCases.save(id, { content: invalid, revision: 0, publicRevision: await toolDraftUseCases.publicRevision(id) }, null);
  const error = await attempt.catch((reason: unknown) => reason);
  const ErrorType = (toolsModule as Record<string, unknown>).ToolValidationError;
  expect(typeof ErrorType).toBe("function");
  expect(error).toBeInstanceOf(ErrorType as typeof ApiException);
  expect(error).toBeInstanceOf(ApiException);
  expect(error).toMatchObject({ status: 400, field: "name", message: "名稱最多 80 個字" });
});

it("巢狀驗證與代稱驗證指出欄位路徑", async () => {
  const nested = { ...payload("valid"), content: { ...checklist, items: [{ id: "a", text: "字".repeat(161), important: true }] } };
  await expect(toolsUseCases.create(nested)).rejects.toMatchObject({ status: 400, field: "items.0.text", message: expect.stringMatching(/清單項目/) });
  await expect(toolsUseCases.create({ ...payload("valid"), slug: "a".repeat(81) })).rejects.toMatchObject({ status: 400, field: "slug", message: expect.stringMatching(/代稱/) });
});

it("改名提交前另一工具取用原代稱，不留下現行代稱的舊紀錄", async () => {
  const first = await listed("race-x");
  const second = await listed("race-b");
  const draft = await save(second, "race-x");
  let pending: Promise<unknown> | undefined;
  await db.$transaction(async (tx) => {
    await tx.tool.update({ where: { id: first }, data: { slug: "race-y" } });
    pending = publish(second, draft.revision);
    await waitUntilBlocked(tx);
    await tx.toolSlugHistory.create({ data: { slug: "race-x", toolId: first } });
  });
  await pending;
  expect(await row(second)).toMatchObject({ slug: "race-x" });
  expect(await db.toolSlugHistory.findUnique({ where: { slug: "race-x" } })).toBeNull();
});

it("上架與建立同時取用同一舊代稱，只有一方成功且不殘留轉址", async () => {
  const owner = await listed("race-old");
  const moved = await save(owner, "race-new");
  await publish(owner, moved.revision);
  const claimant = await listed("claimant");
  const draft = await save(claimant, "race-old");
  let pending: Promise<PromiseSettledResult<unknown>[]> | undefined;
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "slug" FROM "ToolSlugHistory" WHERE "slug" = ${"race-old"} FOR UPDATE`;
    // 上架已改了代稱、卡在清舊紀錄；此時建立同一代稱只能等唯一限制
    const publishing = publish(claimant, draft.revision);
    await waitUntilBlocked(tx);
    pending = Promise.allSettled([publishing, create("race-old")]);
    await waitUntilBlocked(tx, 2);
  });
  expect(await pending!).toMatchObject([{ status: "fulfilled" }, { status: "rejected", reason: { status: 409 } }]);
  expect(await db.tool.count({ where: { slug: "race-old" } })).toBe(1);
  expect(await db.toolSlugHistory.findUnique({ where: { slug: "race-old" } })).toBeNull();
});

it("儲存與讀取回傳最後編輯者名稱與更新時間", async () => {
  const role = await db.role.create({ data: { key: "editor", name: "編輯" } });
  const editor = await db.user.create({ data: { email: "editor@example.com", password: "test", name: "小編", roleId: role.id } });
  const id = await listed();
  const saved = await toolDraftUseCases.save(id, { content: payload("original"), revision: 0, publicRevision: await toolDraftUseCases.publicRevision(id) }, editor.id);
  expect(saved).toMatchObject({ editorName: "小編", updatedAt: expect.any(Date) });
  await db.user.update({ where: { id: editor.id }, data: { deletedAt: new Date() } });
  expect(await toolDraftUseCases.get(id)).toMatchObject({ editorName: "小編", updatedAt: saved.updatedAt });
});
