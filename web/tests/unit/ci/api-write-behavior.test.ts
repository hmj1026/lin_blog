import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { API, PUBLIC_WRITES, ROUTE_FILES, WRITE_METHODS } from "./api-routes";

/** 所有資料庫存取都經過 `prisma`；換成只記錄呼叫的替身，新模組不需另外登記。 */
const database = vi.hoisted(() => {
  const calls: string[] = [];
  const record = (name: string): unknown => new Proxy(() => {}, {
    get: (_target, key) => (key === "then" ? undefined : record(`${name}.${String(key)}`)),
    apply: () => {
      calls.push(name);
      return Promise.resolve(null);
    },
  });
  return { calls, prisma: record("prisma") };
});

vi.mock("@/lib/db", () => ({ prisma: database.prisma }));
vi.mock("@/lib/auth", () => ({
  authOptions: {},
  // 擁有任何權限，403 只可能來自同源檢查
  getSession: async () => ({ user: { id: "u1", roleId: "r1", permissions: Object.assign([], { includes: () => true }) } }),
}));

const SITE = "https://blog.example.test";
/** 各動態片段都給得過格式檢查的值，讓請求走到授權判斷。 */
const PARAMS = { id: "1", versionId: "1", page: "homepage", resource: "homepage", resourceId: "1", revisionId: "1" };

type Handler = (request: Request, context: { params: Promise<typeof PARAMS> }) => Promise<Response>;

const writes: [string, Handler][] = [];

beforeAll(async () => {
  for (const file of ROUTE_FILES) {
    const module = (await import(/* @vite-ignore */ path.join(API, file))) as Record<string, Handler>;
    for (const [method, handler] of Object.entries(module)) {
      const name = `${file} ${method}`;
      if (WRITE_METHODS.has(method) && !(name in PUBLIC_WRITES)) writes.push([name, handler]);
    }
  }
}, 60_000);

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("後台寫入端點缺少 Origin 時的行為", () => {
  it("一律回同源檢查的 403，且沒有存取資料庫", async () => {
    const failures: string[] = [];
    for (const [name, handler] of writes) {
      database.calls.length = 0;
      const request = new Request(`${SITE}/api/probe`, { method: name.split(" ")[1] });
      const response = await handler(request, { params: Promise.resolve(PARAMS) });
      const body = await response.text();
      if (response.status !== 403 || !body.includes(`${SITE}/admin`)) failures.push(`${name}：回應 ${response.status}`);
      if (database.calls.length > 0) failures.push(`${name}：存取了 ${database.calls.join(", ")}`);
    }

    expect(writes.length).toBeGreaterThan(30);
    expect(failures, "寫入端點必須先 `const denied = await requireAdminMutation(...)` 並在拒絕時直接回傳").toEqual([]);
  });
});
