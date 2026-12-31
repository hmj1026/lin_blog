import { describe, expect, it, vi } from "vitest";
import { createInquiryTypeManagement } from "@/modules/inquiries/application/types";
import { createInquirySettings } from "@/modules/inquiries/application/settings";
import { createInquiryNotification } from "@/modules/inquiries/application/notification";
import { inquiryRecord, memoryInquiries, memorySettings, memoryTypes, typeRecord, NOW } from "./memory-ports";

const fields = { name: "顧問諮詢", slug: "consulting", hint: " 請說明主題 ", enabled: true };

describe("邀約類型管理", () => {
  const setup = () => {
    const types = memoryTypes([typeRecord(), typeRecord({ id: "type-2", slug: "lecture", name: "講課邀約", sortOrder: 20 })]);
    return { management: createInquiryTypeManagement({ types: types.repo, now: () => NOW }), rows: types.rows };
  };

  it("新增的類型排在最後，提示去除空白", async () => {
    const { management } = setup();

    expect(await management.create(fields)).toMatchObject({ slug: "consulting", hint: "請說明主題", sortOrder: 30 });
  });

  it("改名與停用", async () => {
    const { management, rows } = setup();

    await management.update("type-project", { name: "新名稱", slug: "project", hint: "", enabled: false });

    expect(rows.get("type-project")).toMatchObject({ name: "新名稱", hint: null, enabled: false });
  });

  it("可選擇欄位組；沒有送出欄位組時新增為無、修改則維持原值", async () => {
    const { management, rows } = setup();

    expect(await management.create(fields)).toMatchObject({ fieldGroup: "NONE" });
    expect(await management.create({ ...fields, slug: "talk", fieldGroup: "LECTURE" })).toMatchObject({ fieldGroup: "LECTURE" });
    await management.update("type-project", { ...fields, slug: "project" });
    expect(rows.get("type-project")!.fieldGroup).toBe("PROJECT");
    await management.update("type-project", { ...fields, slug: "project", fieldGroup: "NONE" });
    expect(rows.get("type-project")!.fieldGroup).toBe("NONE");
  });

  it.each([
    ["不存在的欄位組", { ...fields, fieldGroup: "CUSTOM" }, 400],
    ["重複的網址參數", { ...fields, slug: "lecture" }, 409],
    ["保留的舊參數", { ...fields, slug: "cooperation" }, 400],
    ["缺名稱", { ...fields, name: "" }, 400],
    ["型別錯誤", { ...fields, enabled: "yes" }, 400],
  ])("拒絕%s", async (_label, input, status) => {
    const { management } = setup();

    await expect(management.create(input)).rejects.toMatchObject({ status });
  });

  it("刪除後不在清單上，可由已刪除清單還原", async () => {
    const { management } = setup();

    await management.remove("type-project");
    expect((await management.list()).map((type) => type.id)).toEqual(["type-project", "type-2"]);
    expect((await management.list()).find((type) => type.id === "type-project")!.deletedAt).toEqual(NOW);
    await expect(management.update("type-project", fields)).rejects.toMatchObject({ status: 404 });
    await management.restore("type-project");

    expect((await management.list())[0].deletedAt).toBeNull();
    await expect(management.restore("type-project")).rejects.toMatchObject({ status: 404 });
  });

  it("依指定順序排序；清單須與現有類型一致", async () => {
    const { management } = setup();

    await management.reorder(["type-2", "type-project"]);

    expect((await management.list()).map((type) => type.id)).toEqual(["type-2", "type-project"]);
    await expect(management.reorder(["type-2"])).rejects.toMatchObject({ status: 400 });
    await expect(management.reorder(["type-2", "type-2"])).rejects.toMatchObject({ status: 400 });
    await expect(management.reorder("x")).rejects.toMatchObject({ status: 400 });
  });
});

describe("合作聯絡設定", () => {
  it("儲存表單開關、成功訊息與通知設定", async () => {
    const settings = memorySettings({ showContactForm: false });
    const useCases = createInquirySettings({ settings: settings.repo });

    await useCases.update({ showContactForm: true, contactSuccessMessage: " 收到了 ", inquiryNotifyEnabled: true });
    await useCases.update({ inquiryNotifyEmail: "owner@example.test" });

    expect(settings.current()).toMatchObject({
      showContactForm: true, contactSuccessMessage: "收到了", inquiryNotifyEnabled: true, inquiryNotifyEmail: "owner@example.test",
    });
  });

  it("清空信箱與訊息時存為未設定", async () => {
    const settings = memorySettings({ inquiryNotifyEmail: "owner@example.test", contactSuccessMessage: "x" });

    await createInquirySettings({ settings: settings.repo }).update({ inquiryNotifyEmail: "", contactSuccessMessage: "" });

    expect(settings.current()).toMatchObject({ inquiryNotifyEmail: null, contactSuccessMessage: null });
  });

  it.each([{ inquiryNotifyEmail: "bad" }, { contactSuccessMessage: "字".repeat(501) }, { showContact: true }, {}])("拒絕 %j", async (input) => {
    await expect(createInquirySettings({ settings: memorySettings().repo }).update(input)).rejects.toThrow();
  });
});

describe("合作聯絡通知", () => {
  const enabled = { inquiryNotifyEnabled: true, inquiryNotifyEmail: "owner@example.test" };

  function setup(settingsOverrides = enabled, sender: "ok" | "fail" | "throw" | "none" = "ok") {
    const inquiries = memoryInquiries([inquiryRecord({ note: "內部備註", details: { service: "seo", serviceName: "機密服務", schedule: "機密日期" } })]);
    const send = vi.fn(async (): Promise<{ status: "sent" | "failed" }> => {
      if (sender === "throw") throw new Error("visitor@example.test");
      return { status: sender === "fail" ? "failed" : "sent" };
    });
    const warn = vi.fn();
    const notification = createInquiryNotification({
      inquiries: inquiries.repo,
      settings: memorySettings(settingsOverrides).repo,
      transport: () => sender === "none" ? null : { send, siteUrl: "https://blog.example.test/" },
      now: () => NOW,
      warn,
    });
    return { notification, send, warn, rows: inquiries.rows };
  }

  it("信件只含邀約類型、收件時間與後台連結", async () => {
    const { notification, send, rows } = setup();

    await notification.notify("inquiry-1");

    const [message, options] = send.mock.calls[0] as unknown as [{ to: string; subject: string; text: string; html: string }, { idempotencyKey: string }];
    expect(message.to).toBe("owner@example.test");
    expect(message.text).toContain("接案合作");
    expect(message.text).toContain("2026-12-25");
    expect(message.text).toContain("https://blog.example.test/admin/inquiries/inquiry-1");
    for (const secret of ["王小明", "visitor@example.test", "想談合作", "內部備註", "機密服務", "機密日期"]) {
      expect(JSON.stringify(message)).not.toContain(secret);
    }
    expect(options.idempotencyKey).toBe("inquiry-notify-inquiry-1");
    expect(rows.get("inquiry-1")!.notifyStatus).toBe("SENT");
  });

  it("類型名稱在 HTML 中跳脫", async () => {
    const { notification, send, rows } = setup();
    rows.get("inquiry-1")!.typeName = "<b>&";

    await notification.notify("inquiry-1");

    const [message] = send.mock.calls[0] as unknown as [{ html: string }];
    expect(message.html).toContain("&lt;b&gt;&amp;");
  });

  it.each([
    ["開關關閉", { ...enabled, inquiryNotifyEnabled: false }, "ok"],
    ["未設定信箱（不改寄公開聯絡 Email）", { ...enabled, inquiryNotifyEmail: null }, "ok"],
    ["寄信設定不齊", enabled, "none"],
  ] as const)("%s 時不寄送並記為未啟用", async (_label, settings, sender) => {
    const { notification, send, rows } = setup(settings as typeof enabled, sender);

    await notification.notify("inquiry-1");

    expect(send).not.toHaveBeenCalled();
    expect(rows.get("inquiry-1")!.notifyStatus).toBe("DISABLED");
  });

  it.each(["fail", "throw"] as const)("寄送%s時記為失敗、保留資料，日誌只有識別碼與代碼", async (sender) => {
    const { notification, rows, warn } = setup(enabled, sender);

    await expect(notification.notify("inquiry-1")).resolves.toBeUndefined();

    expect(rows.get("inquiry-1")).toMatchObject({ notifyStatus: "FAILED", message: "想談合作" });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("visitor@example.test");
  });

  it("重寄有 60 秒冷卻，期間回 429 且不寄送", async () => {
    const { notification, send } = setup();
    await notification.resend("inquiry-1");

    await expect(notification.resend("inquiry-1")).rejects.toMatchObject({ status: 429 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("已寄出的狀態不被較晚的失敗覆蓋", async () => {
    const { notification, rows } = setup(enabled, "fail");
    rows.get("inquiry-1")!.notifyStatus = "SENT";

    expect(await notification.resend("inquiry-1")).toBe("FAILED");
    expect(rows.get("inquiry-1")!.notifyStatus).toBe("SENT");
  });

  it("寄送失敗的日誌帶聯絡識別碼與結果代碼", async () => {
    const { notification, warn } = setup(enabled, "fail");

    await notification.notify("inquiry-1");

    expect(warn).toHaveBeenCalledWith("contact.notification_failed", { inquiryId: "inquiry-1", code: "failed" });
  });

  it("重寄使用新的冪等鍵並回報結果", async () => {
    const { notification, send } = setup();

    expect(await notification.resend("inquiry-1")).toBe("SENT");

    const [, options] = send.mock.calls[0] as unknown as [unknown, { idempotencyKey: string }];
    expect(options.idempotencyKey).toBe(`inquiry-notify-inquiry-1-${NOW.getTime()}`);
  });

  it("通知未啟用時拒絕重寄；已刪除或不存在的資料找不到", async () => {
    await expect(setup({ ...enabled, inquiryNotifyEnabled: false }).notification.resend("inquiry-1")).rejects.toMatchObject({ status: 400 });
    const { notification, rows } = setup();
    rows.get("inquiry-1")!.deletedAt = NOW;
    await expect(notification.resend("inquiry-1")).rejects.toMatchObject({ status: 404 });
    await expect(notification.resend("nope")).rejects.toMatchObject({ status: 404 });
  });

  it("回報未啟用的原因", async () => {
    expect(await setup({ inquiryNotifyEnabled: false, inquiryNotifyEmail: null } as never, "none").notification.status())
      .toEqual({ active: false, reasons: ["switch-off", "no-recipient", "mail-not-configured"] });
    expect(await setup().notification.status()).toEqual({ active: true, reasons: [] });
  });
});
