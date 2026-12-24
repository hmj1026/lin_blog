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
const request = (path: string, method = "GET", body?: unknown) =>
  new Request(`http://localhost${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const PII = ["王小明", "visitor@example.test", "想談合作", "內部備註"];
let logs: string[] = [];
let rows: ReturnType<typeof memoryInquiries>["rows"];
let inquiries: ReturnType<typeof memoryInquiries>;

function setup(seed = [inquiryRecord({ note: "內部備註" })]) {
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
  ["更新", () => patchRoute(request("/x", "PATCH", { status: "READ" }), context())],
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
  it("清單只含遮蔽後的 Email，且不可快取", async () => {
    const response = await listRoute(request("/api/admin/inquiries?status=UNREAD"));
    const text = await response.text();

    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(JSON.parse(text).data).toMatchObject({ total: 1, items: [{ maskedEmail: "v***@example.test" }] });
    for (const secret of ["visitor@example.test", "想談合作", "內部備註"]) expect(text).not.toContain(secret);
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
    expect((await patchRoute(request("/x", "PATCH", { status: "REPLIED", note: "新的備註內容" }), context())).status).toBe(200);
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

    const response = await patchRoute(request("/x", "PATCH", { note: "內部備註" }), context());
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

  it("串流輸出符合篩選、未到期且未刪除的資料，含備註、不可快取", async () => {
    setup([
      inquiryRecord({ note: "內部備註" }),
      inquiryRecord({ id: "closed", submissionId: "c", status: "CLOSED", name: "結案者" }),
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
    for (const excluded of ["結案者", "刪除者", "到期者"]) expect(text).not.toContain(excluded);
  });

  it("可能被當成公式的內容前置單引號", async () => {
    setup([inquiryRecord({ name: "=1+1", message: "@SUM(A1)", note: "-2" })]);

    const text = await (await exportCsv()).text();

    expect(text).toContain(`"'=1+1"`);
    expect(text).toContain(`"'@SUM(A1)"`);
    expect(text).toContain(`"'-2"`);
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
    ["清單", () => typesRoute()],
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
    expect((await typesRoute()).status).toBe(200);
  });
});
