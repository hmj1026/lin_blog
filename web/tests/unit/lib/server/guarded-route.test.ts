import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { jsonOk } from "@/lib/api-utils";
import { ApiException, conflict } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { guardedRoute, type RoutePermissions } from "@/lib/server/guarded-route";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getSession }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));

const SITE = "https://blog.example.test";
const handle = vi.fn<() => Promise<Response>>();

const signIn = (...permissions: string[]) =>
  getSession.mockResolvedValue({ user: { id: "u1", roleId: "r1", permissions: ["admin:access", ...permissions] } });

function run(
  { permissions = "a", method = "GET", origin }: { permissions?: RoutePermissions; method?: string; origin?: string } = {},
  errors?: Parameters<typeof guardedRoute>[4],
) {
  const request = new Request(`${SITE}/api/x`, { method, headers: origin ? { origin } : {} });
  return guardedRoute(request, permissions, "admin.x.failed", handle, errors);
}

/** 所有出口都必須禁止快取，因此一併檢查。 */
async function read(response: Response) {
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
  handle.mockImplementation(async () => jsonOk("完成"));
  signIn("a");
});

describe("權限", () => {
  it.each<[string, RoutePermissions, string[], number]>([
    ["單一：具備", "a", ["a"], 200],
    ["單一：缺少", "a", ["b"], 403],
    ["全部：都具備", ["a", "b"], ["a", "b"], 200],
    ["全部：缺第一項", ["a", "b"], ["b"], 403],
    ["全部：缺第二項", ["a", "b"], ["a"], 403],
    ["全部：空清單一律拒絕", [], ["a"], 403],
    ["任一：具備其中一項", { any: ["a", "b"] }, ["b"], 200],
    ["任一：都缺少", { any: ["a", "b"] }, ["c"], 403],
    ["任一：空清單一律拒絕", { any: [] }, ["a"], 403],
  ])("%s", async (_name, permissions, granted, status) => {
    signIn(...granted);
    expect((await read(await run({ permissions }))).status).toBe(status);
    expect(handle).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  });

  it("未登入時先回 401，不因來源不符改變結果", async () => {
    getSession.mockResolvedValue(null);
    expect((await read(await run({ method: "POST" }))).status).toBe(401);
    expect(handle).not.toHaveBeenCalled();
  });

  it("讀取登入狀態失敗時回 500，不執行處理流程", async () => {
    getSession.mockRejectedValue(new Error("db down"));
    expect((await read(await run())).status).toBe(500);
    expect(handle).not.toHaveBeenCalled();
  });
});

describe("同源檢查", () => {
  it.each(["POST", "PUT", "PATCH", "DELETE"])("%s 只接受本站來源", async (method) => {
    for (const origin of [undefined, "https://evil.example.test"]) {
      expect((await read(await run({ method, origin }))).status).toBe(403);
    }
    expect(handle).not.toHaveBeenCalled();
    expect((await read(await run({ method, origin: SITE }))).status).toBe(200);
  });

  it("GET 不需要 Origin", async () => {
    expect(await read(await run())).toEqual({ status: 200, body: { success: true, data: "完成" } });
  });
});

describe("回應與錯誤", () => {
  it("保留處理流程的狀態碼與標頭，但覆寫快取設定", async () => {
    handle.mockResolvedValue(jsonOk("新增", { status: 201, headers: { "X-Test": "1", "Cache-Control": "public" } }));
    const response = await run();
    expect(response.headers.get("x-test")).toBe("1");
    expect((await read(response)).status).toBe(201);
  });

  it("受控錯誤沿用訊息、狀態碼與代碼", async () => {
    handle.mockRejectedValueOnce(conflict("重複")).mockRejectedValueOnce(new ApiException("版本衝突", 409, "VERSION_CONFLICT"));
    expect(await read(await run())).toEqual({ status: 409, body: { success: false, message: "重複" } });
    expect(await read(await run())).toEqual({ status: 409, body: { success: false, message: "版本衝突", code: "VERSION_CONFLICT" } });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("驗證錯誤回 400 與第一項訊息", async () => {
    handle.mockImplementation(async () => jsonOk(z.object({ a: z.string("請填 a"), b: z.string("請填 b") }).parse({})));
    expect(await read(await run())).toEqual({ status: 400, body: { success: false, message: "請填 a" } });
  });

  it.each([
    ["Error", new TypeError("Unique constraint: user@example.com"), "TypeError"],
    ["非 Error", "user@example.com", "UNKNOWN"],
  ])("非預期錯誤（%s）不把內容寫進回應或日誌", async (_name, error, code) => {
    handle.mockRejectedValue(error);
    expect(await read(await run())).toEqual({ status: 500, body: { success: false, message: "系統發生錯誤，請稍後再試" } });
    expect(vi.mocked(logger.error).mock.calls).toEqual([["admin.x.failed", { code }]]);
  });

  it("端點可指定錯誤文案，未對應的錯誤仍走共用流程", async () => {
    const errors = {
      unexpectedMessage: "暫時無法使用",
      map: (error: unknown) => (error instanceof SyntaxError ? Response.json({ message: "格式錯誤" }, { status: 400 }) : undefined),
    };
    handle.mockRejectedValueOnce(new SyntaxError()).mockRejectedValueOnce(conflict("重複")).mockRejectedValueOnce(new Error("原文"));
    expect(await read(await run({}, errors))).toEqual({ status: 400, body: { message: "格式錯誤" } });
    expect((await read(await run({}, errors))).status).toBe(409);
    expect(await read(await run({}, errors))).toEqual({ status: 500, body: { success: false, message: "暫時無法使用" } });
  });
});
