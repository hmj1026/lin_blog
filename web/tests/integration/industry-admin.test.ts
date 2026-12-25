import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listRoute, POST as createRoute, PUT as reorderRoute } from "@/app/api/admin/industries/route";
import { DELETE as deleteRoute, PATCH as restoreRoute, PUT as updateRoute } from "@/app/api/admin/industries/[id]/route";
import { GET as revisionsRoute } from "@/app/api/revisions/[resource]/[resourceId]/route";
import { POST as restoreRevisionRoute } from "@/app/api/revisions/[resource]/[resourceId]/[revisionId]/route";
import { postsUseCases } from "@/modules/posts";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const state = vi.hoisted(() => ({ signedIn: true, permissions: [] as string[], revalidate: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  getSession: async () => (state.signedIn ? { user: { id: "u1", roleId: "r1", permissions: state.permissions } } : null),
}));
vi.mock("next/cache", () => ({ revalidatePath: state.revalidate }));

const db = createTestPrismaClient();
afterAll(() => db.$disconnect());

beforeEach(async () => {
  await truncateAll(db);
  state.signedIn = true;
  state.permissions = ["admin:access", "settings:manage"];
  state.revalidate.mockClear();
});

process.env.NEXTAUTH_URL = "http://localhost:3000";
process.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000";
const request = (method: string, body?: unknown, origin = "http://localhost:3000") => new Request("http://localhost:3000/api/admin/industries", {
  method, headers: { Origin: origin }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const context = (id: string) => ({ params: Promise.resolve({ id }) });

async function create(name: string, slug: string) {
  const response = await createRoute(request("POST", { name, slug, enabled: true }));
  return { status: response.status, ...(await response.json()) };
}

const list = async () => (await (await listRoute(request("GET"))).json()).data as Array<{
  id: string; name: string; slug: string; enabled: boolean; caseCount: number; deletedAt: string | null;
}>;

describe("產業管理", () => {
  it("沒有 settings:manage 或跨來源時拒絕，資料不變", async () => {
    state.permissions = ["admin:access", "posts:write"];
    expect((await create("醫療服務", "medical")).status).toBe(403);
    expect((await listRoute(request("GET"))).status).toBe(403);
    state.permissions = ["admin:access", "settings:manage"];
    expect((await createRoute(request("POST", { name: "醫療服務", slug: "medical" }, "https://evil.example"))).status).toBe(403);
    expect(await db.industry.count()).toBe(0);
  });

  it.each([
    ["GET 清單", () => listRoute(request("GET"))],
    ["POST 新增", () => createRoute(request("POST", { name: "甲", slug: "a" }))],
    ["PUT 排序", () => reorderRoute(request("PUT", { ids: [] }))],
    ["PUT 修改", () => updateRoute(request("PUT", { name: "甲", slug: "a" }), context("x"))],
    ["DELETE 刪除", () => deleteRoute(request("DELETE"), context("x"))],
    ["PATCH 還原", () => restoreRoute(request("PATCH", { restore: true }), context("x"))],
  ])("%s：未登入回 401，缺權限回 403", async (_name, call) => {
    state.signedIn = false;
    expect((await call()).status).toBe(401);
    state.signedIn = true;
    state.permissions = ["admin:access", "posts:write"];
    expect((await call()).status).toBe(403);
  });

  it("更新時省略啟用狀態不改變原值", async () => {
    const industry = (await create("醫療服務", "medical")).data;
    await updateRoute(request("PUT", { name: "醫療服務", slug: "medical", enabled: false }), context(industry.id));

    await updateRoute(request("PUT", { name: "改名", slug: "medical" }), context(industry.id));

    expect((await list())[0]).toMatchObject({ name: "改名", enabled: false });
  });

  it("新增、改名、排序與啟停，每次都讓公開快取失效", async () => {
    const first = (await create("醫療服務", "medical")).data;
    const second = (await create("旅遊服務", "travel")).data;

    await updateRoute(request("PUT", { name: "旅宿服務", slug: "travel", enabled: false }), context(second.id));
    await reorderRoute(request("PUT", { ids: [second.id, first.id] }));

    expect((await list()).map(({ name, enabled }) => [name, enabled])).toEqual([["旅宿服務", false], ["醫療服務", true]]);
    expect(state.revalidate).toHaveBeenCalledTimes(4);
    expect(await db.auditEvent.count({ where: { resourceType: "industry" } })).toBeGreaterThan(0);
  });

  it("名稱必填，網址參數重複（含已刪除）時回報衝突", async () => {
    expect((await create(" ", "blank")).status).toBe(400);
    const first = (await create("醫療服務", "medical")).data;
    await deleteRoute(request("DELETE"), context(first.id));

    expect((await create("醫療", "medical")).status).toBe(409);
    expect(await db.industry.count()).toBe(1);
  });

  it("刪除使用中的產業：列出案例數，案例保留關聯，還原後恢復顯示", async () => {
    const industry = (await create("醫療服務", "medical")).data;
    await postsUseCases.createPost({
      slug: "demo", title: "案例", excerpt: "摘要", content: "內文", type: "CASE", status: "PUBLISHED", industryId: industry.id,
    });
    expect((await list())[0].caseCount).toBe(1);

    await deleteRoute(request("DELETE"), context(industry.id));
    const hidden = await postsUseCases.getReadablePostBySlug({ slug: "demo", allowDraft: false });
    expect(hidden?.caseInfo?.industry).toBeNull();
    expect((await db.post.findUniqueOrThrow({ where: { slug: "demo" } })).industryId).toBe(industry.id);

    await restoreRoute(request("PATCH", { restore: true }), context(industry.id));
    const restored = await postsUseCases.getReadablePostBySlug({ slug: "demo", allowDraft: false });
    expect(restored?.caseInfo?.industry?.name).toBe("醫療服務");
  });

  it("修改保留變更紀錄，可以還原", async () => {
    const industry = (await create("醫療服務", "medical")).data;
    await updateRoute(request("PUT", { name: "改名", slug: "medical", enabled: true }), context(industry.id));
    const params = { resource: "industry", resourceId: industry.id };

    const [revision] = (await (await revisionsRoute(request("GET"), { params: Promise.resolve(params) as never })).json()).data;
    const response = await restoreRevisionRoute(request("POST"), { params: Promise.resolve({ ...params, revisionId: String(revision.id) }) });

    expect(response.status).toBe(200);
    expect((await list())[0].name).toBe("醫療服務");
  });
});
