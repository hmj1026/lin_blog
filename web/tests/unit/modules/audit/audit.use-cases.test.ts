import { describe, expect, it, vi } from "vitest";
import { createAuditUseCases } from "@/modules/audit/application/use-cases";

/** 沒有對應的操作者與對象。 */
const lookups = { listActors: async () => [], findTargets: async () => new Map() };

describe("audit use cases", () => {
  it("寫入前將摘要縮減為非敏感白名單", async () => {
    const repo = { create: vi.fn().mockResolvedValue({ id: "event-1" }), deleteBefore: vi.fn(), listPage: vi.fn() };
    const useCases = createAuditUseCases({ repo: repo as never });
    await useCases.recordAuditEvent({ actorId: "actor-1", action: "user.updated", resourceType: "user", resourceId: "user-1", summary: { fromRoleId: "editor", toRoleId: "admin", password: "secret" } });
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ summary: { fromRoleId: "editor", toRoleId: "admin" } }));
  });

  it("依 365 天保存期限清除過期事件", async () => {
    const repo = { create: vi.fn(), deleteBefore: vi.fn().mockResolvedValue(4), listPage: vi.fn() };
    const useCases = createAuditUseCases({ repo: repo as never });
    const now = new Date("2026-07-19T00:00:00.000Z");
    await expect(useCases.purgeExpiredAuditEvents(now)).resolves.toBe(4);
    expect(repo.deleteBefore).toHaveBeenCalledWith(new Date("2025-07-19T00:00:00.000Z"));
  });

  it("將非法分頁 clamp 並強制 365 天查詢下限", async () => {
    const repo = { create: vi.fn(), deleteBefore: vi.fn(), listPage: vi.fn().mockResolvedValue({ total: 0, items: [] }), ...lookups };
    const useCases = createAuditUseCases({ repo: repo as never });
    await useCases.listAuditEvents({ page: -2, pageSize: 999, actor: " actor ", resource: " role " }, new Date("2026-07-19T00:00:00.000Z"));
    expect(repo.listPage).toHaveBeenCalledWith({ since: new Date("2025-07-19T00:00:00.000Z"), until: undefined, actor: "actor", resource: "role", skip: 0, take: 100 });
  });

  it("將過大的 page clamp 至上界，避免巨大 OFFSET 或整數溢位", async () => {
    const repo = { create: vi.fn(), deleteBefore: vi.fn(), listPage: vi.fn().mockResolvedValue({ total: 0, items: [] }), ...lookups };
    const useCases = createAuditUseCases({ repo: repo as never });
    const result = await useCases.listAuditEvents({ page: 1_000_000_000, pageSize: 20 }, new Date("2026-07-19T00:00:00.000Z"));
    // page 被 clamp 到 10000，skip = (10000 - 1) * 20 = 199980（有界），而非 ~2e10。
    expect(result.page).toBe(10_000);
    expect(repo.listPage).toHaveBeenCalledWith(expect.objectContaining({ skip: 199_980, take: 20 }));
  });

  it("請求頁碼超過保存期限內縮減的總頁數時，以實際最後一頁重查而非回傳空列表", async () => {
    const event = { id: "e1", actorId: "a1", action: "post.published", resourceType: "post", resourceId: "p1", summary: {}, createdAt: new Date() };
    const repo = {
      create: vi.fn(),
      deleteBefore: vi.fn(),
      ...lookups,
      listPage: vi.fn()
        .mockResolvedValueOnce({ total: 1, items: [] })
        .mockResolvedValueOnce({ total: 1, items: [event] }),
    };
    const useCases = createAuditUseCases({ repo: repo as never });
    const result = await useCases.listAuditEvents({ page: 3, pageSize: 20 }, new Date("2026-07-19T00:00:00.000Z"));
    expect(repo.listPage).toHaveBeenNthCalledWith(2, expect.objectContaining({ skip: 0, take: 20 }));
    expect(result).toMatchObject({ total: 1, items: [event], page: 1, pageSize: 20, totalPages: 1 });
  });

  it("until 早於 since 時原樣透傳給 repository，交由查詢條件自然回傳空結果而非拋錯", async () => {
    const since = new Date("2026-07-10T00:00:00.000Z");
    const until = new Date("2026-07-01T00:00:00.000Z");
    const repo = { create: vi.fn(), deleteBefore: vi.fn(), listPage: vi.fn().mockResolvedValue({ total: 0, items: [] }), ...lookups };
    const useCases = createAuditUseCases({ repo: repo as never });

    const result = await useCases.listAuditEvents({ since, until, page: 1, pageSize: 20 }, new Date("2026-07-19T00:00:00.000Z"));

    expect(repo.listPage).toHaveBeenCalledWith(expect.objectContaining({ since, until }));
    expect(result).toEqual({ total: 0, items: [], page: 1, pageSize: 20, totalPages: 1 });
  });

  it("補上等級、操作者姓名、描述與對象；沒有權限的對象不查詢", async () => {
    const event = (id: string, patch: object) => ({
      id, actorId: "a1", action: "post.deleted", resourceType: "post", resourceId: "p1", summary: {}, createdAt: new Date(), ...patch,
    });
    const repo = {
      listPage: vi.fn().mockResolvedValue({ total: 4, items: [
        event("e1", {}), event("e2", { actorId: "account-gone01", action: "legacy.thing" }),
        event("e3", { actorId: "account-null02", action: "user.updated", resourceType: "user", resourceId: "u1" }), event("e4", { actorId: "system" }),
      ] }),
      listActors: vi.fn().mockResolvedValue([{ id: "a1", name: "小星", deleted: false }, { id: "account-null02", name: null, deleted: true }]),
      findTargets: vi.fn().mockResolvedValue(new Map([["post:p1", { name: "標題", kind: "ARTICLE" }]])),
    };
    const { items } = await createAuditUseCases({ repo: repo as never }).listAuditEvents({ permissions: ["posts:write"] });
    expect(items.map(({ level, actorName, description, target }) => [level, actorName, description, target.label])).toEqual([
      ["medium", "小星", "刪除文章或案例", "文章「標題」"],
      ["medium", "未知操作者（gone01）", "其他操作（legacy.thing）", "文章「標題」"],
      ["high", "未設定姓名（null02）（已停用）", "修改使用者", "使用者"],
      ["medium", "系統", "刪除文章或案例", "文章「標題」"],
    ]);
    expect(repo.findTargets.mock.calls[0][0]).not.toContainEqual({ type: "user", id: "u1" });
  });

  it("操作者摘要只使用日期條件", async () => {
    const lastAt = new Date("2026-07-18T00:00:00.000Z");
    const repo = {
      summarizeActors: vi.fn().mockResolvedValue([{ actorId: "a1", total: 3, high: 1, lastAt }]),
      listActors: vi.fn().mockResolvedValue([{ id: "a1", name: "小星", deleted: false }]),
    };
    const since = new Date("2026-07-10T00:00:00.000Z");
    const result = await createAuditUseCases({ repo: repo as never }).listActorSummary({ since }, new Date("2026-07-19T00:00:00.000Z"));
    expect(repo.summarizeActors).toHaveBeenCalledWith({ since, until: undefined });
    expect(result).toEqual([{ actorId: "a1", actorName: "小星", total: 3, high: 1, lastAt }]);
  });
});
