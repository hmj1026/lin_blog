import { beforeEach, describe, expect, it } from "vitest";
import { PublicContentChanged, badRequest } from "@/lib/errors";
import { createPageDraftUseCases } from "@/modules/page-drafts/application/use-cases";
import type { DraftRecord, PageDraftRepository } from "@/modules/page-drafts/application/ports";
import type { DraftPage } from "@/modules/page-drafts/domain";
import type { RevisionContext } from "@/modules/revisions";

type Content = { title: string };

/** 記憶體版儲存庫：同一頁的工作依序執行，失敗時整批回復，與資料庫交易的行為相同。 */
function memoryRepository() {
  const state = {
    drafts: new Map<DraftPage, DraftRecord>(),
    published: new Map<DraftPage, object>(),
    publicRevisions: new Map<DraftPage, number>(),
    history: [] as RevisionContext[],
    sequence: 0,
  };
  let queue: Promise<unknown> = Promise.resolve();
  const revisionOf = (page: DraftPage) => state.publicRevisions.get(page) ?? 0;
  const repo: PageDraftRepository = {
    get: async (page) => state.drafts.get(page) ?? null,
    publicRevision: async (page) => revisionOf(page),
    locked(page, work) {
      const run = queue.then(async () => {
        const before = { drafts: new Map(state.drafts), published: new Map(state.published), publicRevisions: new Map(state.publicRevisions), history: [...state.history] };
        try {
          return await work({
            get: async () => state.drafts.get(page) ?? null,
            async put({ editorId, ...data }) {
              const record = { ...data, revision: ++state.sequence, editorName: editorId, updatedAt: new Date(0) };
              state.drafts.set(page, record);
              return record;
            },
            delete: async () => { state.drafts.delete(page); },
            publicRevision: async () => revisionOf(page),
            async publish(content, revision) {
              state.published.set(page, content);
              state.publicRevisions.set(page, revisionOf(page) + 1);
              state.history.push(revision);
              return { changedFields: ["title"] };
            },
          });
        } catch (error) {
          Object.assign(state, before);
          throw error;
        }
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
  /** 模擬不經草稿的公開內容更新。 */
  const updatePublic = (page: DraftPage) => state.publicRevisions.set(page, revisionOf(page) + 1);
  return { repo, state, updatePublic };
}

const rules = {
  parseDraft(payload: unknown) {
    const { title } = payload as Content;
    if (typeof title !== "string") throw badRequest("結構不符");
    return { title: title.trim() };
  },
  parsePublish(content: object) {
    if (!(content as Content).title) throw badRequest("請填寫標題");
    return content;
  },
};

let memory: ReturnType<typeof memoryRepository>;
let drafts: ReturnType<typeof createPageDraftUseCases>;
const save = (title: string, revision = 0, publicRevision?: number) => (
  drafts.save("about", { content: { title }, revision, publicRevision }, "小編")
);
const content = async () => (await drafts.get("about"))?.content;

beforeEach(() => {
  memory = memoryRepository();
  drafts = createPageDraftUseCases({ repo: memory.repo, rules: { homepage: rules, about: rules, collaboration: rules, services: rules } });
});

describe("儲存草稿", () => {
  it("存入整理後的內容與編輯者，不改變公開內容", async () => {
    const saved = await save("  草稿  ");
    expect(saved).toMatchObject({ content: { title: "草稿" }, editorName: "小編", restored: false, baseRevision: 0 });
    expect(memory.state.published.size).toBe(0);
    expect(await drafts.publicRevision("about")).toBe(0);
  });

  it("修訂號不是最新時拒絕，內容維持先存的版本", async () => {
    const first = await save("甲");
    await save("乙", first.revision);
    await expect(save("丙", first.revision)).rejects.toMatchObject({ status: 412 });
    await expect(save("丙")).rejects.toMatchObject({ status: 412 });
    expect(await content()).toEqual({ title: "乙" });
  });

  it("結構不符或請求缺少修訂號時不寫入", async () => {
    await expect(drafts.save("about", { content: { title: 1 }, revision: 0 }, null)).rejects.toMatchObject({ status: 400 });
    await expect(drafts.save("about", { content: { title: "甲" } }, null)).rejects.toThrow();
    expect(await drafts.get("about")).toBeNull();
  });

  it("新草稿以呼叫端載入時的公開版本為基準，沒有提供時用目前版本", async () => {
    memory.updatePublic("about");
    memory.updatePublic("about");
    expect(await save("甲", 0, 1)).toMatchObject({ baseRevision: 1 });
    await drafts.discard("about", { revision: memory.state.sequence });
    expect(await save("乙")).toMatchObject({ baseRevision: 2 });
  });

  it.each([
    [3, 1, 1],
    [1, 3, 1],
    [2, undefined, 2],
  ])("取代草稿時基準取較舊者：原基準 %s、呼叫端 %s，結果 %s", async (base, loaded, expected) => {
    const first = await save("甲", 0, base);
    expect(await save("乙", first.revision, loaded)).toMatchObject({ baseRevision: expected });
  });
});

describe("捨棄草稿", () => {
  it("刪除看過的草稿", async () => {
    const { revision } = await save("甲");
    await drafts.discard("about", { revision });
    expect(await drafts.get("about")).toBeNull();
  });

  it("修訂號過期回 412，沒有草稿回 404", async () => {
    const { revision } = await save("甲");
    await expect(drafts.discard("about", { revision: revision + 1 })).rejects.toMatchObject({ status: 412 });
    expect(await content()).toEqual({ title: "甲" });
    await drafts.discard("about", { revision });
    await expect(drafts.discard("about", { revision: 0 })).rejects.toMatchObject({ status: 404 });
  });
});

describe("還原到草稿", () => {
  const restore = (revision: number, replace = false) => drafts.restore("about", { title: "舊版" }, { revision, replace, editorId: "管理者" });

  it("沒有草稿時直接放入並標記為還原，基準為目前公開版本", async () => {
    memory.updatePublic("about");
    expect(await restore(0)).toMatchObject({ content: { title: "舊版" }, restored: true, baseRevision: 1 });
    expect(memory.state.published.size).toBe(0);
  });

  it("已有草稿時須同意取代，且修訂號要是看到的那一版", async () => {
    const { revision } = await save("編輯中");
    await expect(restore(revision)).rejects.toMatchObject({ status: 428 });
    await expect(restore(revision - 1, true)).rejects.toMatchObject({ status: 412 });
    expect(await content()).toEqual({ title: "編輯中" });
    expect(await restore(revision, true)).toMatchObject({ content: { title: "舊版" }, restored: true });
  });

  it("還原的草稿再編輯仍保留還原標記，發布紀錄標為還原", async () => {
    const restored = await restore(0);
    const edited = await save("改一下", restored.revision);
    expect(edited.restored).toBe(true);
    await drafts.publish("about", { revision: edited.revision }, "u1");
    expect(memory.state.history).toEqual([{ actorId: "u1", kind: "RESTORE" }]);
  });
});

describe("發布", () => {
  it("寫入公開內容、移除草稿，回傳改變的欄位與新的公開版本", async () => {
    const { revision } = await save("新標題");
    await expect(drafts.publish("about", { revision }, "u1")).resolves.toEqual({ changedFields: ["title"], publicRevision: 1 });
    expect(memory.state.published.get("about")).toEqual({ title: "新標題" });
    expect(memory.state.history).toEqual([{ actorId: "u1", kind: "UPDATE" }]);
    expect(await drafts.get("about")).toBeNull();
  });

  it("驗證失敗時公開內容與草稿都不變", async () => {
    const { revision } = await save("");
    await expect(drafts.publish("about", { revision }, "u1")).rejects.toThrow("請填寫標題");
    expect(memory.state.published.size).toBe(0);
    expect(await content()).toEqual({ title: "" });
  });

  it("公開內容已改變時須以目前版本號確認", async () => {
    const { revision } = await save("草稿");
    memory.updatePublic("about");
    const rejected = drafts.publish("about", { revision }, "u1");
    await expect(rejected).rejects.toBeInstanceOf(PublicContentChanged);
    await expect(rejected).rejects.toMatchObject({ status: 428, publicRevision: 1 });

    memory.updatePublic("about");
    await expect(drafts.publish("about", { revision, confirm: 1 }, "u1")).rejects.toMatchObject({ publicRevision: 2 });
    expect(memory.state.published.size).toBe(0);
    await drafts.publish("about", { revision, confirm: 2 }, "u1");
    expect(memory.state.published.get("about")).toEqual({ title: "草稿" });
  });

  it("沒有草稿回 404；同時發布的後者回 412", async () => {
    await expect(drafts.publish("about", { revision: 0 }, "u1")).rejects.toMatchObject({ status: 404 });
    const { revision } = await save("甲");
    const results = await Promise.allSettled([1, 2].map(() => drafts.publish("about", { revision }, "u1")));
    expect(results.map(({ status }) => status)).toEqual(["fulfilled", "rejected"]);
    expect(results[1]).toMatchObject({ reason: { status: 412 } });
    expect(memory.state.history).toHaveLength(1);
  });
});
