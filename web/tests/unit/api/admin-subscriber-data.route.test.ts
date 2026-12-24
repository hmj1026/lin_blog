import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSubscriptionErasure } from "@/modules/newsletter/application/subscription-erasure";
import { createSubscriptionExport } from "@/modules/newsletter/application/subscription-export";
import type { NewsletterSubscriptionListItem } from "@/modules/newsletter/application/ports";

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  module: {} as Record<string, unknown>,
  audit: vi.fn(async (input: unknown) => Boolean(input)),
}));

vi.mock("@/lib/auth", () => ({ getSession: async () => ({ user: { id: "u1", roleId: "r1", permissions: state.permissions } }) }));
vi.mock("@/modules/newsletter", () => ({
  get newsletterExport() { return state.module.export; },
  get newsletterErasure() { return state.module.erasure; },
}));
vi.mock("@/lib/server/audit-safe", () => ({ recordAuditEventSafely: state.audit }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }));

import * as exportModule from "@/app/api/admin/subscribers/export/route";
import { DELETE as eraseRoute } from "@/app/api/admin/subscribers/[id]/route";
import { logger } from "@/lib/logger";

const VIEW = ["admin:access", "subscribers:view"];
const EXPORT = [...VIEW, "exports:download"];
const CONFIGURE = [...VIEW, "subscribers:configure"];
const EMAIL = "reader@example.test";

function item(overrides: Partial<NewsletterSubscriptionListItem> = {}): NewsletterSubscriptionListItem {
  return {
    id: "s1", name: "=HYPERLINK(1)", email: EMAIL, status: "CONFIRMED", consentNoticeVersion: "2026-09-05-v1", placement: "FOOTER",
    createdAt: new Date("2026-09-01T00:00:00Z"), requestedAt: new Date("2026-09-01T00:00:00Z"),
    confirmedAt: new Date("2026-09-02T16:30:00Z"), lastUnsubscribedAt: null, ...overrides,
  };
}

const list = vi.fn();
const count = vi.fn();
const erase = vi.fn();
/** 由 repository 呼叫 application 的拒絕規則，不在替身重寫。 */
function setup(current: { email: string; status: "PENDING" | "CONFIRMED" | "UNSUBSCRIBED" } = { email: EMAIL, status: "CONFIRMED" }, sending = false) {
  list.mockResolvedValue([item(), item({ id: "s2", name: null, email: "legacy@example.test", placement: null, confirmedAt: null })]);
  count.mockResolvedValue(2);
  erase.mockImplementation(async ({ refuse }) => refuse(current) ?? (sending ? "sending" : "erased"));
  state.module.export = createSubscriptionExport({ repo: { count, listBatch: list } });
  state.module.erasure = createSubscriptionErasure({ repo: { erase } });
}

const exportCsv = (body: object = {}, headers: Record<string, string> = {}) =>
  exportModule.POST(new Request("http://localhost/api/admin/subscribers/export", {
    method: "POST", headers: { Origin: "http://localhost", "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
  }));
const remove = (body: unknown, headers: Record<string, string> = { Origin: "http://localhost", "Content-Type": "application/json" }, id = "s1") =>
  eraseRoute(new Request(`http://localhost/api/admin/subscribers/${id}`, { method: "DELETE", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost");
  state.audit.mockResolvedValue(true);
  state.permissions = [...EXPORT, "subscribers:configure"];
  setup();
});

describe("GET /api/admin/subscribers/export", () => {
  it.each([VIEW, ["admin:access", "exports:download"]])("缺少任一權限（%j）時拒絕，不讀取名單也不建立檔案", async (...permissions) => {
    state.permissions = permissions;

    const response = await exportCsv();

    expect(response.status).toBe(403);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect([count.mock.calls.length, list.mock.calls.length, state.audit.mock.calls.length]).toEqual([0, 0, 0]);
  });

  it("依目前的狀態與搜尋條件匯出名單欄位，不可快取", async () => {
    const response = await exportCsv({ status: "CONFIRMED", q: " reader " });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toMatch(/attachment; filename="subscribers-\d{4}-\d{2}-\d{2}\.csv"/);
    const [header, first, second] = (await response.text()).replace("﻿", "").split("\r\n");
    expect(header).toBe('"Email","姓名","狀態","同意版本","訂閱位置","申請時間","確認時間","取消時間"');
    expect(first).toBe(`"${EMAIL}","'=HYPERLINK(1)","已確認","2026-09-05-v1","頁尾","2026-09-01 08:00:00","2026-09-03 00:30:00",""`);
    expect(second).toContain('"未記錄"');
    for (const call of [count.mock.calls[0][0], list.mock.calls[0][0]]) expect(call).toEqual({ status: "CONFIRMED", search: "reader" });
  });

  it("稽核先寫入狀態條件與筆數，不含 Email 或搜尋文字", async () => {
    await (await exportCsv({ status: "PENDING", q: "reader" })).text();

    expect(state.audit).toHaveBeenCalledWith({
      action: "newsletter.subscriptions_exported", resourceType: "newsletter-subscription", resourceId: "export",
      summary: { affectedCount: 2, filterStatus: "PENDING" },
    });
    expect(JSON.stringify(state.audit.mock.calls)).not.toMatch(/reader/);
  });

  it("稽核寫入失敗時不輸出任何資料", async () => {
    state.audit.mockResolvedValue(false);

    const response = await exportCsv();

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain(EMAIL);
    expect(list).not.toHaveBeenCalled();
  });

  it.each([{ status: "ALL" }, { status: "confirmed" }, { status: 1 }, { q: 1 }, { search: "reader" }])(
    "不認得的篩選內容 %j 回 400",
    async (body) => {
      const response = await exportCsv(body);

      expect(response.status).toBe(400);
      expect(state.audit).not.toHaveBeenCalled();
    },
  );

  it("只接受 POST，搜尋字串不放進網址", () => {
    expect(exportModule).not.toHaveProperty("GET");
  });

  it.each([{ Origin: "https://evil.example" }, { Origin: "" }])("來源不符（%j）時拒絕", async (headers) => {
    const response = await exportCsv({}, headers);

    expect(response.status).toBe(403);
    expect(state.audit).not.toHaveBeenCalled();
  });

  it("沒有狀態參數時與名單相同，匯出已確認", async () => {
    await (await exportCsv()).text();
    expect(count).toHaveBeenCalledWith({ status: "CONFIRMED" });
  });

  it.each(["cross-site", "same-site"])("其他網站（%s）不能發起匯出", async (site) => {
    const response = await exportCsv({}, { "Sec-Fetch-Site": site });

    expect(response.status).toBe(403);
    expect(state.audit).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/admin/subscribers/[id]", () => {
  it.each([VIEW, EXPORT])("沒有設定權限（%j）時拒絕", async (...permissions) => {
    state.permissions = permissions;

    expect((await remove({ email: EMAIL })).status).toBe(403);
    expect(erase).not.toHaveBeenCalled();
  });

  it("跨站請求被拒絕", async () => {
    state.permissions = CONFIGURE;

    expect((await remove({ email: EMAIL }, { Origin: "https://evil.example", "Content-Type": "application/json" })).status).toBe(403);
    expect(erase).not.toHaveBeenCalled();
  });

  it("正確的 Email 刪除成功，操作者交給同一交易寫稽核", async () => {
    state.permissions = CONFIGURE;

    const response = await remove({ email: EMAIL });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ success: true, data: { erased: true } });
    expect(erase).toHaveBeenCalledWith(expect.objectContaining({ id: "s1", actorId: "u1" }));
    // 稽核由刪除交易寫入，路由不再另外盡力寫一次
    expect(state.audit).not.toHaveBeenCalled();
  });

  it.each([
    ["已取消需另外確認", () => setup({ email: EMAIL, status: "UNSUBSCRIBED" }), 400, "CONFIRMATION_REQUIRED"],
    ["找不到", () => erase.mockResolvedValue("not-found"), 404, undefined],
  ])("%s 時以錯誤代碼讓畫面分辨", async (_name, arrange, status, code) => {
    arrange();

    const response = await remove({ email: EMAIL });

    expect(response.status).toBe(status);
    expect((await response.json()).code).toBe(code);
  });

  it("鎖等待逾時回可理解的訊息", async () => {
    erase.mockResolvedValue("busy");

    const response = await remove({ email: EMAIL });

    expect(response.status).toBe(409);
    expect(await response.text()).toContain("請稍後再試");
  });

  it.each([
    ["Email 不符", () => setup(), { email: "other@example.test" }, 400, "Email 與這筆訂閱資料不符"],
    ["已取消但未確認當事人要求", () => setup({ email: EMAIL, status: "UNSUBSCRIBED" }), { email: EMAIL }, 400, "當事人已提出刪除要求"],
    ["信件寄送中", () => setup(undefined, true), { email: EMAIL }, 409, "請稍後再試"],
    ["沒有提供 Email", () => setup(), {}, 400, "Email"],
  ])("%s 時拒絕，回應不含 Email 且不寫稽核", async (_name, arrange, body, status, message) => {
    arrange();

    const response = await remove(body);

    expect(response.status).toBe(status);
    const text = await response.text();
    expect(text).toContain(message);
    expect(text).not.toMatch(/@example\.test/);
    expect(state.audit).not.toHaveBeenCalled();
  });

  it("已取消者配錯誤的 Email 時回報不符，不提示額外確認", async () => {
    setup({ email: EMAIL, status: "UNSUBSCRIBED" });

    const response = await remove({ email: "other@example.test" });

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.message).toContain("Email 與這筆訂閱資料不符");
    expect(body).not.toHaveProperty("code");
  });

  it("已取消者確認當事人要求後可以刪除", async () => {
    setup({ email: EMAIL, status: "UNSUBSCRIBED" });

    expect((await remove({ email: EMAIL, confirmedRequest: true })).status).toBe(200);
  });

  it("非預期錯誤只記錄錯誤類別", async () => {
    erase.mockRejectedValue(new Error(`constraint failed for ${EMAIL}`));

    const response = await remove({ email: EMAIL });

    expect(response.status).toBe(500);
    expect(JSON.stringify([await response.json(), vi.mocked(logger.error).mock.calls])).not.toContain(EMAIL);
  });
});
