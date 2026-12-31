import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryInquiries, memorySettings, memoryTypes, NOW } from "../modules/inquiries/memory-ports";

const state = vi.hoisted(() => ({
  after: [] as Array<() => unknown>,
  submission: undefined as unknown,
  notify: vi.fn(),
}));

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => unknown) => state.after.push(task),
}));
vi.mock("@/modules/inquiries", () => ({
  inquirySubmission: { submit: (input: never) => (state.submission as { submit: (value: never) => unknown }).submit(input) },
  inquiryNotification: { notify: state.notify },
}));

import { POST } from "@/app/api/contact/route";
import { createInquirySubmission } from "@/modules/inquiries/application/submission";

const body = {
  submissionId: "3f0c1d2e-1111-4222-8333-444455556666",
  name: "王小明",
  email: "visitor@example.test",
  typeId: "type-project",
  message: "機密的合作內容",
  consent: true,
  captchaToken: "captcha-token-value",
  details: { service: "seo", budget: "over-100k" },
};

const post = (payload: unknown = body) => POST(new Request("http://localhost/api/contact", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8", "x-real-ip": "203.0.113.9" },
  body: typeof payload === "string" ? payload : JSON.stringify(payload),
}));
const raw = (body: BodyInit, headers: Record<string, string>) =>
  POST(new Request("http://localhost/api/contact", { method: "POST", headers, body, duplex: "half" } as RequestInit));

function setup(options: { showContactForm?: boolean; captchaConfigured?: boolean; verified?: boolean; limited?: boolean; broken?: boolean } = {}) {
  const inquiries = memoryInquiries();
  if (options.broken) inquiries.repo.create = async () => { throw new Error("insert failed: visitor@example.test 王小明"); };
  state.submission = createInquirySubmission({
    inquiries: inquiries.repo,
    types: memoryTypes().repo,
    services: { listOpen: async () => [{ id: "seo", name: "機密服務名稱" }] },
    settings: memorySettings({ showContactForm: options.showContactForm ?? true }).repo,
    captcha: () => ({ verify: async () => options.verified === false ? { ok: false, reason: "provider-error" } : { ok: true } }),
    captchaConfigured: () => options.captchaConfigured ?? true,
    rateLimiter: () => ({ check: async () => options.limited ? { allowed: false, retryAfterSeconds: 42 } : { allowed: true } }),
    now: () => NOW,
  });
  return inquiries.rows;
}

const logs: string[] = [];
const PII = ["王小明", "visitor@example.test", "機密的合作內容", "203.0.113.9", "captcha-token-value", "機密服務名稱", "over-100k"];

describe("POST /api/contact", () => {
  beforeEach(() => {
    state.after.length = 0;
    state.notify.mockReset();
    logs.length = 0;
    for (const method of ["log", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => { logs.push(args.join(" ")); });
    }
  });

  const expectNoPiiInLogs = () => {
    expect(logs.length).toBeGreaterThan(0);
    for (const secret of PII) expect(logs.join("\n")).not.toContain(secret);
  };

  it("成功時先保存再回覆 201，通知在回應後執行", async () => {
    const rows = setup();

    const response = await post();

    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ success: true, data: { message: expect.any(String) } });
    expect([...rows.values()]).toMatchObject([{ details: { service: "seo", serviceName: "機密服務名稱", budget: "over-100k" } }]);
    expect(state.notify).not.toHaveBeenCalled();
    await state.after[0]();
    expect(state.notify).toHaveBeenCalledWith("inquiry-1");
    expectNoPiiInLogs();
  });

  it("重複送出回 200 成功且不再通知", async () => {
    const rows = setup();
    await post();
    state.after.length = 0;

    const response = await post();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true });
    expect(rows.size).toBe(1);
    expect(state.after).toHaveLength(0);
  });

  it.each([
    ["表單關閉", { showContactForm: false }, body, 503],
    ["缺少人機驗證設定", { captchaConfigured: false }, body, 503],
    ["人機驗證失敗", { verified: false }, body, 403],
    ["超過頻率限制", { limited: true }, body, 429],
    ["欄位有誤", {}, { ...body, email: "bad" }, 400],
    ["類型已停用", {}, { ...body, typeId: "gone" }, 409, "typeId"],
    ["填寫期間表單欄位已改", {}, { ...body, details: { topic: "social" } }, 409, "typeId"],
    ["服務已下架", {}, { ...body, details: { service: "gone" } }, 409, "service"],
    ["選項無效", {}, { ...body, details: { budget: "bad" } }, 400, "budget"],
  ])("%s 時不保存", async (_label, options, payload, status, code?: string) => {
    const rows = setup(options);

    const response = await post(payload);

    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ success: false, message: expect.any(String), ...(code ? { code } : {}) });
    expect(rows.size).toBe(0);
    expect(state.after).toHaveLength(0);
    expectNoPiiInLogs();
  });

  it.each(["text/plain", "application/x-www-form-urlencoded", "application/jsonp", ""])("Content-Type %j 在限流前就拒絕", async (type) => {
    const rows = setup({ limited: true });

    const response = await raw(JSON.stringify(body), type ? { "Content-Type": type } : {});

    expect(response.status).toBe(415);
    expect(rows.size).toBe(0);
  });

  it("超過 64KB 回 413，不看 Content-Length，也不讀完整個內容", async () => {
    const rows = setup({ limited: true });
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(16 * 1024).fill(32));
        if (pulled > 100) controller.close();
      },
    });

    const response = await raw(endless, { "Content-Type": "application/json", "Content-Length": "10" });

    expect(response.status).toBe(413);
    expect(pulled).toBeLessThan(10);
    expect(rows.size).toBe(0);
  });

  it("尚未更新的舊頁面沒有送出明細時照常收件", async () => {
    const rows = setup();

    expect((await post({ ...body, details: undefined })).status).toBe(201);
    expect([...rows.values()][0].details).toBeNull();
    expect([...rows.values()][0].consentVersion).toBe("2026-12-25-v1");
  });

  it("限流回應附 Retry-After", async () => {
    setup({ limited: true });

    expect((await post()).headers.get("Retry-After")).toBe("42");
  });

  it.each(["not-json", { ...body, details: { budget: 1 } }, { ...body, consent: "yes" }, { ...body, message: "字".repeat(20001) }, null])("格式不符（%#）回 400", async (payload) => {
    const rows = setup();

    expect((await post(payload)).status).toBe(400);
    expect(rows.size).toBe(0);
  });

  it("無法保存時回 500，錯誤訊息與日誌都不帶例外內容", async () => {
    setup({ broken: true });

    const response = await post();
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(text).toContain("請稍後再試");
    for (const secret of PII) expect(text).not.toContain(secret);
    expectNoPiiInLogs();
    expect(state.after).toHaveLength(0);
  });
});
