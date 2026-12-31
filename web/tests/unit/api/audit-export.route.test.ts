import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { POST } from "@/app/api/admin/audit/export/route";
import { requirePermission } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { Request } from "./helpers/same-origin-request";

const repo = vi.hoisted(() => ({ count: vi.fn(), listAfter: vi.fn(), listActors: vi.fn() }));
vi.mock("@/modules/audit", async () => {
  const { createAuditUseCases } = await import("@/modules/audit/application/use-cases");
  const actions = await import("@/modules/audit/domain/audit-actions");
  const resources = await import("@/modules/audit/domain/audit-resources");
  return { ...actions, ...resources, auditUseCases: createAuditUseCases({ repo: repo as never }) };
});
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: vi.fn() }));
vi.mock("@/lib/api-utils", async (original) => ({
  ...(await original<typeof import("@/lib/api-utils")>()),
  requirePermission: vi.fn(),
}));

const URL_ = "http://localhost/api/admin/audit/export";
const exportWith = (body: unknown = {}, headers: Record<string, string> = {}) =>
  POST(new Request(URL_, {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
  }));
const event = (id: string, patch: object = {}) => ({
  id, actorId: "actor-1", action: "user.updated", resourceType: "user", resourceId: "u1",
  summary: { toRoleId: "admin" }, createdAt: new Date("2026-12-24T16:30:00.000Z"), ...patch,
});
const forbid = (permission: string) => vi.mocked(requirePermission).mockImplementation(async (key) => key === permission
  ? NextResponse.json({ success: false as const, message: "Forbidden" }, { status: 403 }) : null);

describe("POST /api/admin/audit/export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // 保存期限以現在時間計算，固定時鐘避免日期條件隨時間失效
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T00:00:00.000Z") });
    vi.mocked(requirePermission).mockResolvedValue(null);
    vi.mocked(recordAuditEventSafely).mockResolvedValue(true);
    repo.count.mockResolvedValue(1);
    repo.listActors.mockResolvedValue([{ id: "actor-1", name: "=小星", deleted: false }]);
    repo.listAfter.mockResolvedValueOnce([event("e1")]).mockResolvedValue([]);
  });

  afterEach(() => vi.useRealTimers());

  it.each(["audit:view", "exports:download"])("缺少 %s 時拒絕且不讀取", async (permission) => {
    forbid(permission);

    const response = await exportWith();

    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(repo.count).not.toHaveBeenCalled();
    expect(recordAuditEventSafely).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, string>]>([
    ["來自其他來源", { origin: "https://evil.example" }],
    ["由其他網站發起", { "sec-fetch-site": "same-site" }],
  ])("請求%s時拒絕", async (_name, headers) => {
    const response = await exportWith({}, headers);

    expect(response.status).toBe(403);
    expect(repo.count).not.toHaveBeenCalled();
  });

  it("原有欄位的名稱與順序不變，新欄位加在後面；時間用台北時間且不可快取", async () => {
    const response = await exportWith();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toContain("audit-");
    expect(await response.text()).toBe(
      '"時間","Actor","Action","Resource 類型","Resource ID","安全摘要","風險等級","操作者姓名","描述"\r\n'
      + '"2026-12-25 00:30:00","actor-1","user.updated","user","u1","{""toRoleId"":""admin""}","高","\'=小星","修改使用者"\r\n',
    );
  });

  it("摘要再經允許清單過濾，公式字元開頭的值改成文字", async () => {
    repo.listAfter.mockReset().mockResolvedValueOnce([
      event("e1", { resourceId: "=HYPERLINK(1)", actorId: "+1", summary: { toRoleId: "admin", ip: "203.0.113.9", email: "a@b.c" } }),
    ]).mockResolvedValue([]);

    const text = await (await exportWith()).text();

    expect(text).toContain("\"'=HYPERLINK(1)\"");
    expect(text).toContain("\"'+1\"");
    expect(text).not.toContain("203.0.113.9");
    expect(text).not.toContain("a@b.c");
  });

  it("依條件篩選，匯出前記下日期、筆數與有無使用文字篩選，不記文字", async () => {
    repo.count.mockResolvedValue(7);

    await exportWith({ from: "2026-12-01", to: "2026-12-02", actor: " actor-1 ", resource: "user" });

    expect(repo.count).toHaveBeenCalledWith(expect.objectContaining({
      actor: "actor-1", resource: "user",
      since: new Date("2026-12-01T00:00:00.000+08:00"), until: new Date("2026-12-02T23:59:59.999+08:00"),
    }));
    expect(recordAuditEventSafely).toHaveBeenCalledWith({
      action: "audit.exported", resourceType: "audit-log", resourceId: "export",
      summary: { affectedCount: 7, filterFrom: "2026-12-01", filterTo: "2026-12-02", filterActor: true, filterResource: true },
    });
  });

  it("沒有指定迄日時只匯出此刻之前的紀錄，不含這次匯出本身", async () => {
    await exportWith({ from: "", to: "", actor: "", resource: "" });

    const [{ until }] = repo.count.mock.calls[0];
    expect(until.getTime()).toBeLessThan(Date.now());
    expect(vi.mocked(recordAuditEventSafely).mock.calls[0][0].summary)
      .toEqual({ affectedCount: 1, filterActor: false, filterResource: false });
  });

  it("依風險等級與內容類型匯出，並記下條件", async () => {
    // 逐列輸出，讀完回應才會查詢
    await (await exportWith({ level: "high", type: "user" })).text();

    expect(repo.count).toHaveBeenCalledWith(expect.objectContaining({ level: "high", type: "user" }));
    expect(repo.listAfter).toHaveBeenCalledWith(expect.objectContaining({ level: "high", type: "user" }), undefined, 500);
    expect(vi.mocked(recordAuditEventSafely).mock.calls[0][0].summary).toMatchObject({ filterLevel: "high", filterType: "user" });
  });

  it("稽核寫入失敗時不輸出任何資料", async () => {
    vi.mocked(recordAuditEventSafely).mockResolvedValue(false);

    const response = await exportWith();

    expect(response.status).toBe(500);
    expect(repo.listAfter).not.toHaveBeenCalled();
  });

  it.each([
    [{ from: "2026/12/01" }], [{ from: "2026-02-31" }], [{ to: "昨天" }], [{ actor: "a".repeat(101) }],
    [{ resource: 5 }], [{ action: "user.updated" }], [{ level: "最高" }], [{ type: "constructor" }],
  ])("不認得的篩選值 %j 回 400，不擴大匯出範圍", async (body) => {
    const response = await exportWith(body);

    expect(response.status).toBe(400);
    expect(repo.count).not.toHaveBeenCalled();
    expect(recordAuditEventSafely).not.toHaveBeenCalled();
  });
});
