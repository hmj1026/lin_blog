import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 安全合約：活動紀錄沒有任何修改或刪除的後台入口，只由排程依保存期限清除。
 * 這是「不存在」的保證，無法由單一請求觀察，因此檢查原始碼。
 */
const SRC = path.resolve(__dirname, "../../../src");
const files = (directory: string): string[] => readdirSync(path.join(SRC, directory), { recursive: true, encoding: "utf8" })
  .filter((name) => /\.tsx?$/.test(name)).map((name) => path.join(directory, name).split(path.sep).join("/"));
const all = files(".");
const using = (pattern: RegExp) => all.filter((file) => pattern.test(readFileSync(path.join(SRC, file), "utf8"))).sort();

describe("活動紀錄不可修改或刪除", () => {
  it("唯一的活動紀錄端點是匯出，且只接受 POST", async () => {
    const routes = all.filter((file) => /(^|\/)route\.ts$/.test(file) && /audit/i.test(file));

    expect(routes).toEqual(["app/api/admin/audit/export/route.ts"]);
    const route = await import("@/app/api/admin/audit/export/route");
    expect(["GET", "PUT", "PATCH", "DELETE"].filter((method) => method in route)).toEqual([]);
  });

  it("寫入資料表的操作只有新增與依保存期限清除", () => {
    expect(using(/auditEvent\s*\.\s*(update|updateMany|upsert|delete)\b/i)).toEqual([]);
    expect(using(/auditEvent\s*\.\s*deleteMany/)).toEqual(["modules/audit/infrastructure/prisma/audit.repository.prisma.ts"]);
    expect(using(/(UPDATE|DELETE\s+FROM|TRUNCATE)\s+"?AuditEvent/i)).toEqual([]);
  });

  it("清除只由維運排程呼叫", () => {
    const callers = using(/purgeExpiredAuditEvents/).filter((file) => !file.startsWith("modules/audit/"));

    expect(callers.every((file) => file.startsWith("modules/maintenance/") || file.includes("api/cron/"))).toBe(true);
    expect(callers.length).toBeGreaterThan(0);
  });
});
