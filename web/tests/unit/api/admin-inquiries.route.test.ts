import { beforeEach, describe, expect, it, vi } from "vitest";
import { createInquiryHandling } from "@/modules/inquiries/application/handling";
import { createInquiryNotification } from "@/modules/inquiries/application/notification";
import { createInquirySettings } from "@/modules/inquiries/application/settings";
import { createInquiryTypeManagement } from "@/modules/inquiries/application/types";
import { DAY, NOW, inquiryRecord, memoryInquiries, memorySettings, memoryTypes, typeRecord } from "../modules/inquiries/memory-ports";

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  module: {} as Record<string, unknown>,
  audit: vi.fn(async (input: unknown) => Boolean(input)),
  updateSite: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getSession: async () => ({ user: { id: "u1", roleId: "r1", permissions: state.permissions } }),
}));
vi.mock("@/modules/inquiries", async () => ({
  ...(await import("@/modules/inquiries/application/handling")),
  get inquiryHandling() { return state.module.handling; },
  get inquiryNotification() { return state.module.notification; },
  get inquirySettings() { return state.module.settings; },
  get inquiryTypes() { return state.module.types; },
}));
vi.mock("@/lib/server/audit-safe", () => ({
  recordAuditEventSafely: state.audit,
  changedFieldNames: (payload: object) => Object.keys(payload),
}));
vi.mock("@/modules/site-settings", () => ({ siteSettingsUseCases: { updateDefault: state.updateSite } }));
vi.mock("@/lib/server/revision-context", () => ({ revisionContext: async () => ({ actorId: "u1" }) }));
vi.mock("@/lib/server/public-cache", () => ({ revalidatePublicContent: state.revalidate }));

import { GET as listRoute } from "@/app/api/admin/inquiries/route";
import { DELETE as deleteRoute, GET as detailRoute, PATCH as patchRoute } from "@/app/api/admin/inquiries/[id]/route";
import { POST as notifyRoute } from "@/app/api/admin/inquiries/[id]/notify/route";
import { GET as exportRoute } from "@/app/api/admin/inquiries/export/route";
import { PUT as settingsRoute } from "@/app/api/admin/inquiries/settings/route";
import { GET as typesRoute, POST as createTypeRoute, PUT as reorderTypesRoute } from "@/app/api/admin/inquiry-types/route";
import { DELETE as deleteTypeRoute, PATCH as restoreTypeRoute, PUT as updateTypeRoute } from "@/app/api/admin/inquiry-types/[id]/route";

const MANAGE = ["admin:access", "inquiries:manage"];
const EXPORT = [...MANAGE, "exports:download"];
const TYPES = ["admin:access", "settings:manage"];
const context = (id = "inquiry-1") => ({ params: Promise.resolve({ id }) });
const request = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = { Origin: "http://localhost" }) =>
  new Request(`http://localhost${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const version = { updatedAt: NOW.toISOString() };
const PII = ["王小明", "visitor@example.test", "想談合作", "內部備註", "=機密服務"];
let logs: string[] = [];
let rows: ReturnType<typeof memoryInquiries>["rows"];
let inquiries: ReturnType<typeof memoryInquiries>;

function setup(seed = [inquiryRecord({ note: "內部備註", details: { service: "seo", serviceName: "=機密服務", budget: "30k-100k" } })]) {
  inquiries = memoryInquiries(seed);
  rows = inquiries.rows;
  const settings = memorySettings({ inquiryNotifyEnabled: true, inquiryNotifyEmail: "owner@example.test" });
  state.module = {
    handling: createInquiryHandling({ inquiries: inquiries.repo, now: () => NOW }),
    notification: createInquiryNotification({
      inquiries: inquiries.repo, settings: settings.repo, now: () => NOW, warn: vi.fn(),
      transport: () => ({ siteUrl: "https://blog.example.test", send: async () => ({ status: "failed" }) }),
    }),
    settings: createInquirySettings({ settings: settings.repo }),
    types: createInquiryTypeManagement({ types: memoryTypes([typeRecord()]).repo, now: () => NOW }),
  };
}

const auditCalls = () => JSON.stringify(state.audit.mock.calls);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost");
  state.permissions = EXPORT;
  logs = [];
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => { logs.push(args.join(" ")); });
  }
  setup();
});

const inquiryOperations: Array<[string, () => Promise<Response>]> = [
  ["清單", () => listRoute(request("/api/admin/inquiries"))],
  ["詳情", () => detailRoute(request("/x"), context())],
  ["更新", () => patchRoute(request("/x", "PATCH", { status: "READ", ...version }), context())],
  ["刪除", () => deleteRoute(request("/x", "DELETE"), context())],
  ["重寄", () => notifyRoute(request("/x", "POST"), context())],
  ["匯出", () => exportRoute(request("/api/admin/inquiries/export"))],
];

describe("聯絡資料 API 權限", () => {
  it.each(inquiryOperations)("只有編輯權限時拒絕%s，不透露內容", async (_label, call) => {
    state.permissions = ["admin:access", "posts:write", "settings:manage", "exports:download"];

    const response = await call();
    const text = await response.text();

    expect(response.status).toBe(403);
    for (const secret of PII) expect(text).not.toContain(secret);
    expect(rows.get("inquiry-1")).toMatchObject({ status: "UNREAD", deletedAt: null });
    expect(state.audit).not.toHaveBeenCalled();
  });
});

describe("聯絡資料 API", () => {
  it("拒絕寫入舊結案狀態，允許改為不合作", async () => {
    const patch = (status: string) => patchRoute(request("/x", "PATCH", { status, ...version }), context());
    expect((await patch("CLOSED")).status).toBe(400);
    expect(rows.get("inquiry-1")!.status).toBe("UNREAD");
    expect((await patch("DECLINED")).status).toBe(200);
    expect(rows.get("inquiry-1")!.status).toBe("DECLINED");
  });

  it("清單只含遮蔽後的 Email，且不可快取", async () => {
    const response = await listRoute(request("/api/admin/inquiries?status=UNREAD"));
    const text = await response.text();

    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(JSON.parse(text).data).toMatchObject({ total: 1, items: [{ maskedEmail: "v***@example.test" }] });
    for (const secret of ["visitor@example.test", "想談合作", "內部備註", "=機密服務", "30k-100k"]) expect(text).not.toContain(secret);
  });

  it("詳情含完整 Email 與備註，不含送出識別碼，且不改變狀態", async () => {
    const response = await detailRoute(request("/x"), context());
    const { data } = await response.json();

    expect(data).toMatchObject({ email: "visitor@example.test", note: "內部備註", message: "想談合作", status: "UNREAD" });
    expect(data).not.toHaveProperty("submissionId");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(rows.get("inquiry-1")!.status).toBe("UNREAD");
  });

  it("更新、刪除、還原與重寄都留下不含個資的稽核", async () => {
    expect((await patchRoute(request("/x", "PATCH", { status: "REPLIED", note: "新的備註內容", ...version }), context())).status).toBe(200);
    expect((await deleteRoute(request("/x", "DELETE"), context())).status).toBe(200);
    expect((await patchRoute(request("/x", "PATCH", { restore: true }), context())).status).toBe(200);
    expect((await notifyRoute(request("/x", "POST"), context())).status).toBe(200);

    expect(state.audit.mock.calls.map(([event]) => (event as { action: string }).action))
      .toEqual(["inquiry.updated", "inquiry.deleted", "inquiry.restored", "inquiry.notification_resent"]);
    expect(state.audit.mock.calls[0][0]).toMatchObject({
      resourceId: "inquiry-1", summary: { fromStatus: "UNREAD", toStatus: "REPLIED", changedFields: ["status", "note"] },
    });
    for (const secret of [...PII, "新的備註內容"]) expect(auditCalls()).not.toContain(secret);
  });

  it("封存的資料回 409，提示先解除封存", async () => {
    setup([inquiryRecord({ status: "ARCHIVED" })]);

    const response = await deleteRoute(request("/x", "DELETE"), context());

    expect(response.status).toBe(409);
    expect((await response.json()).message).toContain("解除封存");
    expect(state.audit).not.toHaveBeenCalled();
  });

  it("非預期錯誤只記錄類別，不回傳也不記錄例外內容", async () => {
    inquiries.repo.update = async () => { throw new Error("update failed: 內部備註 visitor@example.test"); };

    const response = await patchRoute(request("/x", "PATCH", { note: "內部備註", ...version }), context());
    const text = await response.text();

    expect(response.status).toBe(500);
    for (const secret of PII) expect(text + logs.join("")).not.toContain(secret);
    expect(logs.join("")).toContain("admin.inquiries");
  });
});

describe("聯絡資料匯出 API", () => {
  const exportCsv = (query = "") => exportRoute(request(`/api/admin/inquiries/export${query}`));

  it.each([MANAGE, ["admin:access", "exports:download"]])("缺少任一權限（%j）時拒絕", async (...permissions) => {
    state.permissions = permissions;

    const response = await exportCsv();

    expect(response.status).toBe(403);
    expect(response.headers.get("content-type")).not.toContain("csv");
  });

  it("CSV 匯出包含處理中與不合作的狀態名稱", async () => {
    setup([
      inquiryRecord({ status: "READ" }),
      inquiryRecord({ id: "b", submissionId: "b", status: "DECLINED" }),
    ]);
    const csv = await (await exportCsv()).text();
    expect(csv).toContain("處理中");
    expect(csv).toContain("不合作");
  });

  it("匯出舊結案網址只列出封存資料", async () => {
    setup([inquiryRecord({ name: "未讀者" }), inquiryRecord({ id: "a", submissionId: "a", status: "ARCHIVED", name: "封存者" })]);
    const response = await exportCsv("?status=CLOSED");
    const csv = await response.text();
    expect(response.status).toBe(200);
    expect(csv).toContain("封存者");
    expect(csv).not.toContain("未讀者");
  });

  it("串流輸出符合篩選、未到期且未刪除的資料，含備註、不可快取", async () => {
    setup([
      inquiryRecord({ note: "內部備註" }),
      inquiryRecord({ id: "declined", submissionId: "c", status: "DECLINED", name: "不合作者" }),
      inquiryRecord({ id: "deleted", submissionId: "d", deletedAt: NOW, name: "刪除者" }),
      inquiryRecord({ id: "expired", submissionId: "e", expiresAt: new Date(NOW.getTime() - DAY), name: "到期者" }),
    ]);

    const response = await exportCsv("?status=UNREAD");
    const bytes = new Uint8Array(await response.arrayBuffer());
    const text = new TextDecoder().decode(bytes);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="inquiries-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(text).toContain("visitor@example.test");
    expect(text).toContain("內部備註");
    for (const excluded of ["不合作者", "刪除者", "到期者"]) expect(text).not.toContain(excluded);
  });

  it("可能被當成公式的內容前置單引號", async () => {
    setup([inquiryRecord({ name: "=1+1", message: "@SUM(A1)", note: "-2" })]);

    const text = await (await exportCsv()).text();

    expect(text).toContain(`"'=1+1"`);
    expect(text).toContain(`"'@SUM(A1)"`);
    expect(text).toContain(`"'-2"`);
  });

  it("類型欄位以中文名稱接在最後，內容同樣防公式；沒有的欄位留空", async () => {
    setup([
      inquiryRecord({ id: "3", details: { service: "seo", serviceName: "=機密服務", budget: "30k-100k" } }),
      inquiryRecord({ id: "2", submissionId: "2", details: { topic: "seo-ai-search", schedule: "+3 月中" } }),
      inquiryRecord({ id: "1", submissionId: "1" }),
    ]);

    const [header, first, second, third] = (await (await exportCsv()).text()).trimEnd().split("\r\n").map((line) => line.split(","));

    expect(header.slice(-7)).toEqual(['"內部備註"', '"想詢問的服務"', '"每月行銷預算"', '"講題方向"', '"預計日期與人數"', '"體驗類型"', '"希望的合作形式"']);
    expect(first.slice(-6)).toEqual([`"'=機密服務"`, '"3–10 萬元"', '""', '""', '""', '""']);
    expect(second.slice(-6)).toEqual(['""', '""', '"SEO／AI 搜尋"', `"'+3 月中"`, '""', '""']);
    expect(third.slice(-6)).toEqual(Array(6).fill('""'));
  });

  it("稽核記載條件與筆數，不含個資", async () => {
    await (await exportCsv("?status=UNREAD&type=type-project")).text();

    expect(state.audit).toHaveBeenCalledWith(expect.objectContaining({
      action: "inquiry.exported",
      summary: { affectedCount: 1, filterStatus: "UNREAD", filterTypeId: "type-project" },
    }));
    for (const secret of PII) expect(auditCalls()).not.toContain(secret);
  });

  it("稽核寫入失敗時不輸出任何資料", async () => {
    state.audit.mockResolvedValueOnce(false);
    const read = vi.spyOn(inquiries.repo, "listBatch");

    const response = await exportCsv();

    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).not.toContain("csv");
    for (const secret of PII) expect(await response.clone().text()).not.toContain(secret);
    expect(read).not.toHaveBeenCalled();
  });
});

describe("合作聯絡設定 API", () => {
  const put = (body: unknown) => settingsRoute(request("/x", "PUT", body));

  it("需要站點設定權限", async () => {
    state.permissions = MANAGE;

    expect((await put({ showContactForm: true })).status).toBe(403);
  });

  it("聯絡頁欄位走站點設定保留變更紀錄，其餘寫入合作聯絡設定，並清除公開快取", async () => {
    state.permissions = TYPES;

    const response = await put({ showContact: true, contactTitle: "來信", showContactForm: true, inquiryNotifyEmail: "me@example.test" });

    expect(response.status).toBe(200);
    expect(state.updateSite).toHaveBeenCalledWith({ showContact: true, contactTitle: "來信" }, { actorId: "u1" });
    expect(state.revalidate).toHaveBeenCalled();
    expect(state.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "inquiry.settings_updated" }));
    expect(auditCalls()).not.toContain("me@example.test");
  });

  it("欄位錯誤回 400，不寫入任何一邊", async () => {
    state.permissions = TYPES;

    const response = await put({ showContact: true, inquiryNotifyEmail: "bad" });

    expect(response.status).toBe(400);
    expect(state.updateSite).not.toHaveBeenCalled();
  });
});

describe("邀約類型 API", () => {
  const type = { name: "顧問諮詢", slug: "consulting", hint: "", enabled: true };
  const operations: Array<[string, () => Promise<Response>]> = [
    ["清單", () => typesRoute(request("/x"))],
    ["新增", () => createTypeRoute(request("/x", "POST", type))],
    ["排序", () => reorderTypesRoute(request("/x", "PUT", { ids: ["type-project"] }))],
    ["更新", () => updateTypeRoute(request("/x", "PUT", type), context("type-project"))],
    ["刪除", () => deleteTypeRoute(request("/x", "DELETE"), context("type-project"))],
    ["還原", () => restoreTypeRoute(request("/x", "PATCH", { restore: true }), context("type-project"))],
  ];

  it.each(operations)("沒有站點設定權限時拒絕%s", async (_label, call) => {
    state.permissions = EXPORT;

    expect((await call()).status).toBe(403);
    expect(state.revalidate).not.toHaveBeenCalled();
  });

  it("新增、排序、停用、刪除與還原都清除公開快取並稽核", async () => {
    state.permissions = TYPES;

    expect((await createTypeRoute(request("/x", "POST", type))).status).toBe(201);
    expect((await reorderTypesRoute(request("/x", "PUT", { ids: ["type-2", "type-project"] }))).status).toBe(200);
    expect((await updateTypeRoute(request("/x", "PUT", { ...type, slug: "project", enabled: false }), context("type-project"))).status).toBe(200);
    expect((await deleteTypeRoute(request("/x", "DELETE"), context("type-project"))).status).toBe(200);
    expect((await restoreTypeRoute(request("/x", "PATCH", { restore: true }), context("type-project"))).status).toBe(200);

    expect(state.revalidate).toHaveBeenCalledTimes(5);
    expect(state.audit).toHaveBeenCalledTimes(5);
    expect((await typesRoute(request("/x"))).status).toBe(200);
  });
});

describe("後台寫入的同源檢查", () => {
  const writes: Array<[string, (headers: Record<string, string>) => Promise<Response>]> = [
    ["更新", (headers) => patchRoute(request("/x", "PATCH", { status: "READ", ...version }, headers), context())],
    ["刪除", (headers) => deleteRoute(request("/x", "DELETE", undefined, headers), context())],
    ["重寄", (headers) => notifyRoute(request("/x", "POST", undefined, headers), context())],
    ["設定", (headers) => settingsRoute(request("/x", "PUT", { showContactForm: false }, headers))],
    ["新增類型", (headers) => createTypeRoute(request("/x", "POST", { name: "n", slug: "n", hint: "", enabled: true }, headers))],
    ["排序", (headers) => reorderTypesRoute(request("/x", "PUT", { ids: ["type-project"] }, headers))],
    ["更新類型", (headers) => updateTypeRoute(request("/x", "PUT", {}, headers), context("type-project"))],
    ["刪除類型", (headers) => deleteTypeRoute(request("/x", "DELETE", undefined, headers), context("type-project"))],
    ["還原類型", (headers) => restoreTypeRoute(request("/x", "PATCH", { restore: true }, headers), context("type-project"))],
  ];

  it.each(writes)("%s拒絕缺少、跨站或偽造的來源", async (_label, call) => {
    state.permissions = [...EXPORT, "settings:manage"];
    const rejected: Array<Record<string, string>> = [
      {}, { Origin: "null" }, { Origin: "https://evil.example" }, { Origin: "http://localhost", "Sec-Fetch-Site": "cross-site" },
    ];

    for (const headers of rejected) expect((await call(headers)).status).toBe(403);

    expect(rows.get("inquiry-1")).toMatchObject({ status: "UNREAD", deletedAt: null });
    expect(state.audit).not.toHaveBeenCalled();
    expect(state.revalidate).not.toHaveBeenCalled();
  });
});

describe("匯出的來源與篩選檢查", () => {
  const exportWith = (query: string, headers: Record<string, string>) =>
    exportRoute(request(`/api/admin/inquiries/export${query}`, "GET", undefined, headers));

  it.each(["cross-site", "same-site"])("Sec-Fetch-Site 為 %s 時回 403", async (site) => {
    const response = await exportWith("", { "Sec-Fetch-Site": site });

    expect(response.status).toBe(403);
    expect(state.audit).not.toHaveBeenCalled();
  });

  it.each([{}, { "Sec-Fetch-Site": "same-origin" }, { "Sec-Fetch-Site": "none" }])("允許 %j", async (headers) => {
    expect((await exportWith("", headers as Record<string, string>)).status).toBe(200);
  });

  it.each(["a b", "x".repeat(65), "<script>", "a/b"])("類型參數 %j 格式不符時回 400，不匯出", async (type) => {
    const response = await exportWith(`?type=${encodeURIComponent(type)}`, {});

    expect(response.status).toBe(400);
    expect(state.audit).not.toHaveBeenCalled();
  });

  it.each(["unread", "DELETED", "UNREAD "])("不認得的狀態 %j 回 400，不可退回匯出全部", async (status) => {
    const response = await exportWith(`?status=${encodeURIComponent(status)}`, {});

    expect(response.status).toBe(400);
    expect(state.audit).not.toHaveBeenCalled();
  });

  it("空白狀態視為未篩選", async () => {
    expect((await exportWith("?status=", {})).status).toBe(200);
  });

  it("匯出內容的時間使用台北時間", async () => {
    vi.stubEnv("TZ", "UTC");
    setup([inquiryRecord({ createdAt: new Date("2026-12-24T16:30:00.000Z") })]);

    const text = await (await exportWith("", {})).text();

    expect(text).toContain("2026-12-25 00:30:00");
    vi.unstubAllEnvs();
  });
});

describe("合作聯絡設定部分寫入", () => {
  it("站點設定寫入失敗時，已寫入的表單設定仍清除公開快取", async () => {
    state.permissions = TYPES;
    state.updateSite.mockRejectedValueOnce(new Error("down"));

    const response = await settingsRoute(request("/x", "PUT", { showContactForm: false, contactTitle: "來信" }));

    expect(response.status).toBe(500);
    expect(state.revalidate).toHaveBeenCalled();
    expect(state.audit).toHaveBeenCalledWith(expect.objectContaining({
      action: "inquiry.settings_updated", summary: { changedFields: ["showContactForm"] },
    }));
  });

  it("什麼都沒寫入時不留稽核", async () => {
    state.permissions = TYPES;
    state.updateSite.mockRejectedValueOnce(new Error("down"));

    expect((await settingsRoute(request("/x", "PUT", { contactTitle: "來信" }))).status).toBe(500);
    expect(state.audit).not.toHaveBeenCalled();
    expect(state.revalidate).not.toHaveBeenCalled();
  });
});
