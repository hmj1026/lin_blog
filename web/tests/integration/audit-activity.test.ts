import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { auditUseCases } from "@/modules/audit";
import { maintenanceOrchestrator } from "@/modules/maintenance";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const db = createTestPrismaClient();
beforeEach(() => truncateAll(db));
afterAll(() => db.$disconnect());

const NOW = new Date("2026-12-25T00:00:00.000Z");
const ACTIONS = ["user.updated", "posts.batch_delete", "settings.updated", "legacy.unknown", "media.updated"];

/** 依序循環各動作；越後面越舊。 */
const seed = (count: number, patch: (index: number) => object = () => ({})) => db.auditEvent.createMany({
  data: Array.from({ length: count }, (_, index) => ({
    id: `e${String(index).padStart(4, "0")}`, actorId: "actor-1", action: ACTIONS[index % ACTIONS.length],
    resourceType: "site-settings", resourceId: "default", createdAt: new Date(NOW.getTime() - index * 1000), ...patch(index),
  })),
});

describe("風險等級篩選（資料庫）", () => {
  it.each([
    ["high", ["posts.batch_delete", "user.updated"]],
    ["medium", ["legacy.unknown", "settings.updated"]],
    ["low", ["media.updated"]],
  ] as const)("%s：總筆數、分頁、儀表板筆數與匯出一致，未登錄的動作屬於中", async (level, actions) => {
    await seed(100);
    const expected = actions.length * 20;
    const pageSize = 15;
    const ids: string[] = [];
    const seen = new Set<string>();
    for (let page = 1; page <= Math.ceil(expected / pageSize); page += 1) {
      const result = await auditUseCases.listAuditEvents({ level, page, pageSize }, NOW);
      expect(result).toMatchObject({ total: expected, page, totalPages: Math.ceil(expected / pageSize) });
      for (const event of result.items) {
        expect(event.level).toBe(level);
        ids.push(event.id);
        seen.add(event.action);
      }
    }
    expect(new Set(ids).size).toBe(expected);
    expect([...seen].sort()).toEqual([...actions]);
    expect(await auditUseCases.countAuditEvents({ level }, NOW)).toBe(expected);

    const { count, rows } = auditUseCases.exportAuditEvents({ level }, NOW);
    const exported: string[] = [];
    for await (const row of rows) exported.push(row.id);
    expect(await count()).toBe(expected);
    expect(exported).toEqual(ids);
  });

  it("內容類型完全相符，可與等級一起使用", async () => {
    await seed(10, (index) => (index < 5 ? { resourceType: "user", resourceId: "u1" } : { resourceId: "user" }));
    expect((await auditUseCases.listAuditEvents({ type: "user" }, NOW)).total).toBe(5);
    expect((await auditUseCases.listAuditEvents({ type: "user", level: "high" }, NOW)).total).toBe(2);
    // 舊網址的文字條件仍同時比對類型與識別碼
    expect((await auditUseCases.listAuditEvents({ resource: "user" }, NOW)).total).toBe(10);
  });
});

describe("操作者與對象（資料庫）", () => {
  it("姓名、停用標示、摘要次數與對象連結", async () => {
    const role = await db.role.create({ data: { key: "R", name: "編輯" } });
    const user = (id: string, name: string, deletedAt: Date | null = null) =>
      db.user.create({ data: { id, name, email: `${id}@example.com`, password: "x", roleId: role.id, deletedAt } });
    await user("actor-1", "小星");
    await user("actor-2", "阿明", NOW);
    const live = await db.post.create({ data: { slug: "a", title: "案例甲", excerpt: "", content: "", type: "CASE" } });
    const gone = await db.post.create({ data: { slug: "b", title: "已刪", excerpt: "", content: "", deletedAt: NOW } });
    const category = await db.category.create({ data: { slug: "c", name: "舊分類", deletedAt: NOW } });
    const about = (id: string) => ({ action: "post.published", resourceType: "post", resourceId: id });
    const rows = [
      { actorId: "actor-1", ...about(live.id) }, { actorId: "actor-2", ...about(gone.id) },
      { actorId: "account-missing", action: "role.updated", resourceType: "role", resourceId: role.id },
      { actorId: "actor-1", action: "user.disabled", resourceType: "user", resourceId: "actor-2" },
      { actorId: "system", ...about(live.id) },
      { actorId: "actor-1", action: "category.deleted", resourceType: "category", resourceId: category.id },
      { actorId: "actor-1", action: "post.deleted", resourceType: "post", resourceId: "purged" },
    ];
    await seed(rows.length, (index) => rows[index]);

    const { items } = await auditUseCases.listAuditEvents({ permissions: ["posts:write", "categories:manage", "roles:manage", "users:manage"] }, NOW);
    expect(items.map(({ actorName, target }) => [actorName, target.label, target.href])).toEqual([
      ["小星", "案例「案例甲」", `/admin/cases/${live.id}`],
      ["阿明（已停用）", "文章「已刪（已刪除）」", undefined],
      ["未知操作者（issing）", "角色「編輯」", "/admin/roles"],
      ["小星", "使用者「阿明（已停用）」", undefined],
      ["系統", "案例「案例甲」", `/admin/cases/${live.id}`],
      ["小星", "分類「舊分類（已刪除）」", undefined],
      ["小星", "文章與案例", undefined],
    ]);

    const summary = await auditUseCases.listActorSummary({ until: NOW }, NOW);
    expect(summary.map(({ actorName, total, high }) => [actorName, total, high])).toEqual([
      ["小星", 4, 1], ["阿明（已停用）", 1, 0], ["未知操作者（issing）", 1, 1], ["系統", 1, 0],
    ]);
    expect(summary[0].lastAt).toEqual(NOW);
    // 期間外的操作不計入
    expect(await auditUseCases.listActorSummary({ since: new Date(NOW.getTime() - 500) }, NOW)).toHaveLength(1);
  });
});

it("到期排程發布後，以系統為操作者留下一筆紀錄；再次執行不重複", async () => {
  const post = await db.post.create({
    data: { slug: "due", title: "標題", type: "ARTICLE", excerpt: "摘要", content: "<p>內文</p>", status: "SCHEDULED", publishedAt: new Date(Date.now() - 60_000) },
  });
  await maintenanceOrchestrator.run();
  await maintenanceOrchestrator.run();
  expect(await db.auditEvent.findMany({ select: { actorId: true, action: true, resourceId: true, summary: true } })).toEqual([
    { actorId: "system", action: "post.published", resourceId: post.id, summary: { scope: "ARTICLE", fromStatus: "SCHEDULED", toStatus: "PUBLISHED" } },
  ]);
});
