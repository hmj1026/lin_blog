import { describe, expect, it, vi } from "vitest";
import { createInquirySubmission } from "@/modules/inquiries/application/submission";
import { CONTACT_CONSENT_VERSION, DEFAULT_SUCCESS_MESSAGE } from "@/modules/inquiries/client";
import { DAY, NOW, memoryInquiries, memorySettings, memoryTypes, typeRecord } from "./memory-ports";

const input = {
  submissionId: "3f0c1d2e-1111-4222-8333-444455556666",
  name: " 王小明 ",
  email: " Visitor@Example.test ",
  typeId: "type-project",
  message: "想談合作",
  consent: true,
  captchaToken: "token",
  sourceKey: "203.0.113.1",
};

function setup(options: {
  settings?: Parameters<typeof memorySettings>[0];
  types?: Parameters<typeof memoryTypes>[0];
  captchaConfigured?: boolean;
  services?: Array<{ id: string; name: string }>;
} = {}) {
  const inquiries = memoryInquiries();
  const verify = vi.fn(async (): Promise<{ ok: true } | { ok: false; reason: "invalid-token" }> => ({ ok: true }));
  const check = vi.fn(async (): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }> => ({ allowed: true }));
  const services = options.services ?? [{ id: "seo", name: "搜尋行銷" }];
  const submission = createInquirySubmission({
    inquiries: inquiries.repo,
    services: { listOpen: async () => [...services] },
    types: memoryTypes(options.types).repo,
    settings: memorySettings(options.settings).repo,
    captcha: () => ({ verify }),
    captchaConfigured: () => options.captchaConfigured ?? true,
    rateLimiter: () => ({ check }),
    now: () => NOW,
  });
  return { submission, rows: inquiries.rows, verify, check, services };
}

describe("合作聯絡送出", () => {
  it("成功送出：保存內容、收件時間、同意版本、類型名稱與 180 天後的清除時間", async () => {
    const { submission, rows } = setup();

    const result = await submission.submit({ ...input, details: {} });

    expect(result).toEqual({ status: "created", id: "inquiry-1", message: DEFAULT_SUCCESS_MESSAGE });
    expect([...rows.values()][0]).toMatchObject({
      name: "王小明", email: "Visitor@Example.test", message: "想談合作", typeName: "接案合作",
      consentVersion: CONTACT_CONSENT_VERSION, createdAt: NOW, expiresAt: new Date(NOW.getTime() + 180 * DAY),
      status: "UNREAD",
    });
  });

  it("回覆後台設定的成功訊息", async () => {
    const { submission } = setup({ settings: { contactSuccessMessage: "三天內回覆" } });

    expect(await submission.submit(input)).toMatchObject({ message: "三天內回覆" });
  });

  it.each([
    ["name", { name: "  " }],
    ["name", { name: "字".repeat(101) }],
    ["email", { email: "" }],
    ["email", { email: "not-an-email" }],
    ["email", { email: "a@b" }],
    ["email", { email: `${"a".repeat(250)}@example.test` }],
    ["typeId", { typeId: "" }],
    ["message", { message: " " }],
    ["message", { message: "字".repeat(5001) }],
    ["consent", { consent: false }],
  ])("欄位有誤（%s）時不保存並指出欄位", async (field, change) => {
    const { submission, rows, verify } = setup();

    const result = await submission.submit({ ...input, ...change });

    expect(result).toMatchObject({ status: "invalid" });
    expect(result.status === "invalid" && Object.keys(result.errors)).toEqual([field]);
    expect(rows.size).toBe(0);
    expect(verify).not.toHaveBeenCalled();
  });

  it("識別碼格式不符時不保存", async () => {
    const { submission, rows } = setup();

    expect(await submission.submit({ ...input, submissionId: "x" })).toMatchObject({ status: "invalid" });
    expect(rows.size).toBe(0);
  });

  it.each([
    ["聯絡頁關閉", { settings: { showContact: false } }],
    ["表單開關關閉", { settings: { showContactForm: false } }],
    ["沒有啟用中的類型", { types: [typeRecord({ enabled: false }), typeRecord({ id: "type-2", slug: "b", deletedAt: NOW })] }],
    ["缺少人機驗證設定", { captchaConfigured: false }],
  ])("%s 時直接拒絕，不驗證也不保存", async (_label, options) => {
    const { submission, rows, check, verify } = setup(options);

    expect(await submission.submit(input)).toEqual({ status: "unavailable" });
    expect(rows.size).toBe(0);
    expect(check).toHaveBeenCalledTimes(1);
    expect(verify).not.toHaveBeenCalled();
  });

  it("已保存的識別碼重試時，即使表單已關閉仍回覆成功；仍受限流", async () => {
    const settings = memorySettings();
    const inquiries = memoryInquiries();
    let allowed = true;
    const submission = createInquirySubmission({
      inquiries: inquiries.repo, types: memoryTypes().repo, settings: settings.repo, services: { listOpen: async () => [] },
      captcha: () => ({ verify: async () => ({ ok: true }) }), captchaConfigured: () => true,
      rateLimiter: () => ({ check: async () => allowed ? { allowed: true } : { allowed: false, retryAfterSeconds: 5 } }),
      now: () => NOW,
    });
    await submission.submit(input);
    await settings.repo.update({ showContactForm: false });

    expect(await submission.submit(input)).toMatchObject({ status: "duplicate" });
    allowed = false;
    expect(await submission.submit(input)).toMatchObject({ status: "rate-limited" });
  });

  /** 在人機驗證期間執行一段後台變更。 */
  async function submitWhileChanging(change: (deps: { types: ReturnType<typeof memoryTypes>; settings: ReturnType<typeof memorySettings> }) => unknown) {
    const types = memoryTypes([typeRecord(), typeRecord({ id: "type-2", slug: "lecture" })]);
    const settings = memorySettings();
    const inquiries = memoryInquiries();
    const submission = createInquirySubmission({
      inquiries: inquiries.repo, types: types.repo, settings: settings.repo, services: { listOpen: async () => [] },
      captcha: () => ({
        verify: async () => {
          await change({ types, settings });
          return { ok: true };
        },
      }),
      captchaConfigured: () => true,
      rateLimiter: () => ({ check: async () => ({ allowed: true }) }),
      now: () => NOW,
    });
    return { result: await submission.submit(input), rows: inquiries.rows };
  }

  it("人機驗證期間類型被停用時不寫入", async () => {
    const { result, rows } = await submitWhileChanging(({ types }) => { types.rows.get("type-project")!.enabled = false; });

    expect(result).toEqual({ status: "type-unavailable" });
    expect(rows.size).toBe(0);
  });

  it.each([{ showContactForm: false }, { showContact: false }])("人機驗證期間表單被關閉（%j）時不收件", async (closed) => {
    const { result, rows } = await submitWhileChanging(({ settings }) => settings.repo.update(closed));

    expect(result).toEqual({ status: "unavailable" });
    expect(rows.size).toBe(0);
  });

  it("所選類型已停用時不保存", async () => {
    const { submission, rows } = setup({ types: [typeRecord(), typeRecord({ id: "type-off", slug: "off", enabled: false })] });

    expect(await submission.submit({ ...input, typeId: "type-off" })).toEqual({ status: "type-unavailable" });
    expect(rows.size).toBe(0);
  });

  it("超過頻率限制時不保存", async () => {
    const { submission, rows, check } = setup();
    check.mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });

    expect(await submission.submit(input)).toEqual({ status: "rate-limited", retryAfterSeconds: 30 });
    expect(rows.size).toBe(0);
  });

  it("人機驗證失敗時不保存", async () => {
    const { submission, rows, verify } = setup();
    verify.mockResolvedValue({ ok: false, reason: "invalid-token" });

    expect(await submission.submit(input)).toEqual({ status: "captcha-failed", reason: "invalid-token" });
    expect(rows.size).toBe(0);
  });

  it("相同識別碼重送回覆成功但不新增，即使驗證 token 已用過", async () => {
    const { submission, rows, verify } = setup();
    await submission.submit(input);
    verify.mockResolvedValue({ ok: false, reason: "invalid-token" });

    expect(await submission.submit(input)).toEqual({ status: "duplicate", message: DEFAULT_SUCCESS_MESSAGE });
    expect(rows.size).toBe(1);
  });

  it("並行重複送出只保存一筆，只有一次回報新建立", async () => {
    const { submission, rows } = setup();

    const results = await Promise.all([submission.submit(input), submission.submit(input)]);

    expect(results.map((result) => result.status).sort()).toEqual(["created", "duplicate"]);
    expect(rows.size).toBe(1);
  });

  it("可用性回報所有未顯示表單的原因", async () => {
    const { submission } = setup({ settings: { showContact: false, showContactForm: false }, types: [], captchaConfigured: false });

    expect(await submission.availability()).toMatchObject({
      available: false, reasons: ["contact-page-off", "form-off", "no-enabled-type", "captcha-not-configured"],
    });
  });

  it("公開表單只提供啟用中類型的公開欄位", async () => {
    const { submission } = setup({ types: [typeRecord(), typeRecord({ id: "type-off", slug: "off", enabled: false })] });

    expect(await submission.availability()).toEqual({
      available: true, reasons: [],
      types: [{ id: "type-project", slug: "project", name: "接案合作", hint: "請說明專案內容", fieldGroup: "PROJECT" }],
      services: [{ id: "seo", name: "搜尋行銷" }],
    });
  });

  it("沒有接案類型時不提供服務清單", async () => {
    const { submission } = setup({ types: [typeRecord({ fieldGroup: "LECTURE" })] });

    expect((await submission.availability()).services).toEqual([]);
  });
});

describe("依類型的選填欄位", () => {
  const saved = (rows: ReturnType<typeof setup>["rows"]) => [...rows.values()][0]?.details;

  it("保存當時的服務名稱，忽略未知欄位與其他類型的空白欄位", async () => {
    const { submission, rows, services } = setup();

    await submission.submit({ ...input, details: { service: "seo", budget: "over-100k", topic: " ", other: "x" } });
    services[0].name = "改名後";

    expect(saved(rows)).toEqual({ service: "seo", serviceName: "搜尋行銷", budget: "over-100k" });
  });

  it.each([
    ["舊頁面沒有送出明細", typeRecord(), undefined],
    ["全部留空", typeRecord(), { service: "", budget: "" }],
    ["類型沒有欄位組", typeRecord({ fieldGroup: "NONE" }), {}],
  ])("%s 時照常收件，明細為空", async (_label, type, details) => {
    const { submission, rows } = setup({ types: [type] });

    expect(await submission.submit({ ...input, details })).toMatchObject({ status: "created" });
    expect(saved(rows)).toBeNull();
    expect([...rows.values()][0].consentVersion).toBe(details === undefined ? "2026-12-25-v1" : CONTACT_CONSENT_VERSION);
  });

  it("欄位組改為無時，已填的服務不可直接丟棄", async () => {
    const { submission, rows, verify } = setup({ types: [typeRecord({ fieldGroup: "NONE" })] });
    expect(await submission.submit({ ...input, details: { service: "seo" } })).toEqual({ status: "fields-changed" });
    expect(rows.size).toBe(0);
    expect(verify).not.toHaveBeenCalled();
  });

  it("選項不在清單時指出欄位，不驗證也不保存", async () => {
    const { submission, rows, verify } = setup();

    const result = await submission.submit({ ...input, details: { budget: "bad" } });

    expect(result).toEqual({ status: "invalid", errors: { budget: expect.any(String) } });
    expect(verify).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
  });

  it("所選服務已下架時不保存，也不消耗人機驗證", async () => {
    const { submission, rows, verify } = setup();

    expect(await submission.submit({ ...input, details: { service: "gone" } })).toEqual({ status: "service-unavailable" });
    expect(verify).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
  });

  it("人機驗證期間服務下架時不保存", async () => {
    const { submission, rows, verify, services } = setup();
    verify.mockImplementation(async () => { services.length = 0; return { ok: true }; });

    expect(await submission.submit({ ...input, details: { service: "seo" } })).toEqual({ status: "service-unavailable" });
    expect(rows.size).toBe(0);
  });
});
