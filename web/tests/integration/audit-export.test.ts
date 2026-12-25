import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { auditUseCases } from "@/modules/audit";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const db = createTestPrismaClient();
afterAll(() => db.$disconnect());
const DAY = 86_400_000;
const NOW = new Date("2026-12-25T00:00:00.000Z");

const seed = (count: number, patch: (index: number) => object = () => ({})) => db.auditEvent.createMany({
  data: Array.from({ length: count }, (_, index) => ({
    id: `e${String(index).padStart(5, "0")}`, actorId: "actor-1", action: "user.updated",
    resourceType: "user", resourceId: "u1",
    // 每三筆共用同一時間，批次邊界落在相同時間上
    createdAt: new Date(NOW.getTime() - Math.floor(index / 3) * 1000),
    ...patch(index),
  })),
});

async function exported(input: Parameters<typeof auditUseCases.exportAuditEvents>[0]) {
  const { count, rows } = auditUseCases.exportAuditEvents(input, NOW);
  const ids: string[] = [];
  for await (const row of rows) ids.push(row.id);
  return { count: await count(), ids };
}

describe("活動紀錄匯出（資料庫）", () => {
  beforeEach(() => truncateAll(db));

  it("超過一批時以游標續讀，不重複也不遺漏", async () => {
    await seed(1205);

    const { count, ids } = await exported({ until: NOW });

    expect(count).toBe(1205);
    expect(ids).toHaveLength(1205);
    expect(new Set(ids).size).toBe(1205);
    // 時間新到舊，同時間以識別碼遞減
    expect(ids.slice(0, 4)).toEqual(["e00002", "e00001", "e00000", "e00005"]);
  });

  it("條件與畫面相同：操作者、資源、日期與 365 天保存邊界", async () => {
    const at = (days: number) => new Date(NOW.getTime() - days * DAY);
    const rows = [
      { createdAt: at(1) }, { createdAt: at(1), actorId: "other" }, { createdAt: at(1), resourceType: "post", resourceId: "p1" },
      { createdAt: at(40) }, { createdAt: at(366) },
    ];
    await seed(rows.length, (index) => rows[index]);

    expect(await exported({ until: NOW, actor: "actor", resource: "user" })).toEqual({ count: 2, ids: ["e00000", "e00003"] });
    expect((await exported({ until: NOW, since: at(2) })).ids.sort()).toEqual(["e00000", "e00001", "e00002"]);
    expect((await exported({ until: at(30) })).ids).toEqual(["e00003"]);
  });
});
