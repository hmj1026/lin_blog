import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

vi.mock("@/lib/db", () => ({
  prisma: {
    auditEvent: { create: vi.fn(), deleteMany: vi.fn(), count: vi.fn(), findMany: vi.fn() },
    ...Object.fromEntries(["tool", "post", "upload", "contactInquiry", "category", "tag", "industry", "inquiryType", "role"]
      .map((model) => [model, { findMany: vi.fn() }])),
  },
}));

import { auditRepositoryPrisma } from "@/modules/audit/infrastructure/prisma/audit.repository.prisma";

describe("auditRepositoryPrisma", () => {
  beforeEach(() => vi.clearAllMocks());

  it("建立具 actor、action、resource 與摘要的事件", async () => {
    vi.mocked(prisma.auditEvent.create).mockResolvedValue({ id: "event-1" } as never);
    const input = { actorId: "actor-1", action: "role.updated" as const, resourceType: "role", resourceId: "role-1", summary: { changedFields: ["permissions"] } };
    await auditRepositoryPrisma.create(input);
    expect(prisma.auditEvent.create).toHaveBeenCalledWith({ data: input });
  });

  it("刪除 cutoff 之前的事件並回傳筆數", async () => {
    vi.mocked(prisma.auditEvent.deleteMany).mockResolvedValue({ count: 3 });
    const cutoff = new Date("2025-07-19T00:00:00.000Z");
    await expect(auditRepositoryPrisma.deleteBefore(cutoff)).resolves.toBe(3);
    expect(prisma.auditEvent.deleteMany).toHaveBeenCalledWith({ where: { createdAt: { lt: cutoff } } });
  });

  it("以日期、actor、resource 做有界分頁查詢", async () => {
    vi.mocked(prisma.auditEvent.count).mockResolvedValue(1);
    vi.mocked(prisma.auditEvent.findMany).mockResolvedValue([{ id: "event-1" }] as never);
    const since = new Date("2025-07-19T00:00:00.000Z");
    const until = new Date("2026-07-19T23:59:59.999Z");
    const result = await auditRepositoryPrisma.listPage({ since, until, actor: "actor-1", resource: "role-1", skip: 20, take: 20 });
    expect(result).toEqual({ total: 1, items: [{ id: "event-1" }] });
    expect(prisma.auditEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { createdAt: { gte: since, lte: until }, actorId: { contains: "actor-1", mode: "insensitive" }, OR: [{ resourceType: { contains: "role-1", mode: "insensitive" } }, { resourceId: { contains: "role-1", mode: "insensitive" } }] },
      skip: 20,
      take: 20,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }));
  });

  it.each([
    ["tool", "tool", { content: { name: "名稱" } }, { name: "名稱" }],
    ["post", "post", { title: "名稱", type: "CASE" }, { name: "名稱", kind: "CASE" }],
    ["upload", "upload", { originalName: "名稱" }, { name: "名稱" }],
    ["contact-inquiry", "contactInquiry", {}, {}],
    ["category", "category", { name: "名稱" }, { name: "名稱" }],
    ["tag", "tag", { name: "名稱" }, { name: "名稱" }],
    ["industry", "industry", { name: "名稱" }, { name: "名稱" }],
    ["inquiry-type", "inquiryType", { name: "名稱" }, { name: "名稱" }],
    ["role", "role", { name: "名稱" }, { name: "名稱" }],
  ] as const)("%s 的對象查詢包含已刪除資料並標記", async (type, model, row, expected) => {
    const findMany = vi.mocked(prisma[model].findMany);
    findMany.mockResolvedValue([{ id: "gone", ...row, deletedAt: new Date() }, { id: "live", ...row, deletedAt: null }] as never);
    const found = await auditRepositoryPrisma.findTargets([{ type, id: "gone" }, { type, id: "live" }]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ["gone", "live"] } } }));
    expect(found.get(`${type}:gone`)).toEqual({ ...expected, deleted: true });
    expect(found.get(`${type}:live`)).toEqual({ ...expected, deleted: false });
  });

  it("合作聯絡的對象查詢只讀識別碼與刪除狀態，不讀訪客資料", async () => {
    vi.mocked(prisma.contactInquiry.findMany).mockResolvedValue([]);
    await auditRepositoryPrisma.findTargets([{ type: "contact-inquiry", id: "inquiry-1" }]);
    expect(prisma.contactInquiry.findMany).toHaveBeenCalledWith(expect.objectContaining({ select: { id: true, deletedAt: true } }));
  });

  it.each([
    ["high", { in: expect.arrayContaining(["user.updated"]) }],
    ["low", { in: expect.arrayContaining(["auth.login_succeeded"]) }],
    ["medium", { notIn: expect.arrayContaining(["user.updated", "auth.login_succeeded"]) }],
  ] as const)("%s 等級轉成資料庫條件，筆數與清單相同", async (level, action) => {
    vi.mocked(prisma.auditEvent.count).mockResolvedValue(0);
    vi.mocked(prisma.auditEvent.findMany).mockResolvedValue([]);
    await auditRepositoryPrisma.listPage({ since: new Date(0), level, type: "user", skip: 0, take: 20 });
    const where = expect.objectContaining({ action, resourceType: "user" });
    expect(prisma.auditEvent.count).toHaveBeenCalledWith({ where });
    expect(prisma.auditEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
  });
});
