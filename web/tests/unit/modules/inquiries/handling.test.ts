import { describe, expect, it } from "vitest";
import { createInquiryHandling } from "@/modules/inquiries/application/handling";
import { DAY, NOW, inquiryRecord, memoryInquiries } from "./memory-ports";

const soon = new Date(NOW.getTime() + 3 * DAY);

function setup(seed = [inquiryRecord()]) {
  const inquiries = memoryInquiries(seed);
  return { handling: createInquiryHandling({ inquiries: inquiries.repo, now: () => NOW }), rows: inquiries.rows };
}

describe("合作聯絡處理", () => {
  it("清單只含遮蔽後的 Email，不含內容與備註", async () => {
    const { handling } = setup([inquiryRecord({ note: "內部備註", expiresAt: soon })]);

    const result = await handling.list({});

    expect(result.items).toEqual([{
      id: "inquiry-1", name: "王小明", maskedEmail: "v***@example.test", typeName: "接案合作", status: "UNREAD",
      createdAt: NOW, expiresAt: soon, deletedAt: null, expiringSoon: true,
    }]);
    expect(JSON.stringify(result)).not.toContain("visitor@example.test");
    expect(JSON.stringify(result)).not.toContain("內部備註");
  });

  it("依狀態與類型篩選並分頁", async () => {
    const seed = Array.from({ length: 25 }, (_, index) => inquiryRecord({
      id: `inquiry-${String(index).padStart(2, "0")}`, submissionId: `s-${index}`,
      status: index < 22 ? "UNREAD" : "DECLINED", typeId: index === 0 ? "type-other" : "type-project",
    }));
    const { handling } = setup(seed);

    expect(await handling.list({ status: "UNREAD", page: 2 })).toMatchObject({ total: 22, page: 2, totalPages: 2, items: [{}, {}] });
    expect((await handling.list({ status: "DECLINED" })).total).toBe(3);
    expect((await handling.list({ typeId: "type-other" })).total).toBe(1);
    expect((await handling.list({ page: 99 })).page).toBe(2);
  });

  it("到期資料在清單、詳情、未讀摘要與匯出都看不到，即使已刪除或封存", async () => {
    const past = new Date(NOW.getTime());
    const { handling } = setup([
      inquiryRecord({ id: "a", submissionId: "a", expiresAt: past }),
      inquiryRecord({ id: "b", submissionId: "b", expiresAt: past, deletedAt: NOW }),
      inquiryRecord({ id: "c", submissionId: "c", expiresAt: past, status: "ARCHIVED" }),
    ]);

    expect((await handling.list({})).total).toBe(0);
    expect((await handling.list({ deleted: true })).total).toBe(0);
    await expect(handling.detail("a")).rejects.toMatchObject({ status: 404 });
    await expect(handling.restore("b")).rejects.toMatchObject({ status: 404 });
    await expect(handling.update("c", { status: "READ", updatedAt: NOW.toISOString() })).rejects.toMatchObject({ status: 404 });
    expect(await handling.unreadSummary()).toEqual({ total: 0, latest: [] });
    expect(await handling.unreadCount()).toBe(0);
    expect(await handling.exportCount({})).toBe(0);
  });

  it("詳情含完整欄位，開啟不改變狀態", async () => {
    const { handling, rows } = setup([inquiryRecord({ note: "備註" })]);

    expect(await handling.detail("inquiry-1")).toMatchObject({
      id: "inquiry-1", name: "王小明", email: "visitor@example.test", typeName: "接案合作", message: "想談合作",
      createdAt: NOW, status: "UNREAD", note: "備註",
    });
    expect(rows.get("inquiry-1")!.status).toBe("UNREAD");
  });

  it("狀態可任意互換並儲存備註，回傳異動欄位供稽核", async () => {
    const { handling, rows } = setup();

    const first = await handling.update("inquiry-1", { status: "ARCHIVED", note: " 已回電 ", updatedAt: NOW.toISOString() });
    expect(first).toMatchObject({ fromStatus: "UNREAD", toStatus: "ARCHIVED", changedFields: ["status", "note"] });
    expect(rows.get("inquiry-1")).toMatchObject({ status: "ARCHIVED", note: "已回電" });
    await handling.update("inquiry-1", { status: "UNREAD", note: "", updatedAt: first.updatedAt.toISOString() });
    expect(rows.get("inquiry-1")).toMatchObject({ status: "UNREAD", note: null });
  });

  it("只送一個欄位時不覆寫另一個欄位", async () => {
    const { handling, rows } = setup([inquiryRecord({ status: "REPLIED", note: "原備註" })]);

    await handling.update("inquiry-1", { note: "新備註", updatedAt: NOW.toISOString() });

    expect(rows.get("inquiry-1")).toMatchObject({ status: "REPLIED", note: "新備註" });
  });

  it("版本過期回 409，不覆寫他人的變更", async () => {
    const { handling, rows } = setup();
    await handling.update("inquiry-1", { note: "甲", updatedAt: NOW.toISOString() });

    await expect(handling.update("inquiry-1", { note: "乙", updatedAt: NOW.toISOString() }))
      .rejects.toMatchObject({ status: 409, message: expect.stringContaining("重新載入") });
    expect(rows.get("inquiry-1")!.note).toBe("甲");
  });

  it("標記處理中只適用目前未讀的資料", async () => {
    const unread = setup();
    expect(await unread.handling.update("inquiry-1", { markRead: true, updatedAt: NOW.toISOString() }))
      .toMatchObject({ fromStatus: "UNREAD", toStatus: "READ" });
    const replied = setup([inquiryRecord({ status: "REPLIED" })]);

    await expect(replied.handling.update("inquiry-1", { markRead: true, updatedAt: NOW.toISOString() })).rejects.toMatchObject({ status: 409 });
    expect(replied.rows.get("inquiry-1")!.status).toBe("REPLIED");
  });

  it.each([
    { status: "CLOSED" }, { status: "OTHER" }, { note: "字".repeat(5001) }, {}, { name: "改名" }, { markRead: true, status: "DECLINED" },
  ])("不接受 %j", async (change) => {
    const { handling } = setup();

    await expect(handling.update("inquiry-1", { ...change, updatedAt: NOW.toISOString() })).rejects.toMatchObject({ status: 400 });
  });

  it.each([{ status: "READ" }, { status: "READ", updatedAt: "昨天" }])("缺少或錯誤的版本 %j 回 400", async (change) => {
    await expect(setup().handling.update("inquiry-1", change)).rejects.toMatchObject({ status: 400 });
  });

  it("表單關閉後，既有資料仍可檢視、處理、刪除、還原與匯出", async () => {
    // 處理端不讀表單設定：只注入收件資料即可完成全部操作
    const { handling } = setup();
    const { updatedAt } = await handling.detail("inquiry-1");

    await handling.update("inquiry-1", { status: "DECLINED", updatedAt: updatedAt.toISOString() });
    await handling.remove("inquiry-1");
    await handling.restore("inquiry-1");

    expect((await handling.list({ status: "DECLINED" })).total).toBe(1);
    expect(await handling.exportCount({})).toBe(1);
  });

  it("刪除後移入已刪除清單，可還原且不延長期限", async () => {
    const { handling, rows } = setup();

    await handling.remove("inquiry-1");
    expect((await handling.list({})).total).toBe(0);
    expect((await handling.list({ deleted: true })).total).toBe(1);
    await handling.restore("inquiry-1");

    expect(rows.get("inquiry-1")).toMatchObject({ deletedAt: null, expiresAt: new Date(NOW.getTime() + 180 * DAY) });
  });

  it("封存的資料須先解除封存才能刪除", async () => {
    const { handling, rows } = setup([inquiryRecord({ status: "ARCHIVED" })]);

    await expect(handling.remove("inquiry-1")).rejects.toMatchObject({ status: 409, message: expect.stringContaining("解除封存") });
    expect(rows.get("inquiry-1")!.deletedAt).toBeNull();
  });

  it("刪除不存在或已刪除的資料回報找不到", async () => {
    const { handling } = setup([inquiryRecord({ deletedAt: NOW })]);

    await expect(handling.remove("inquiry-1")).rejects.toMatchObject({ status: 404 });
    await expect(handling.remove("nope")).rejects.toMatchObject({ status: 404 });
  });

  it("未讀摘要只含類型與收件時間，最多五筆", async () => {
    const seed = Array.from({ length: 7 }, (_, index) => inquiryRecord({
      id: `inquiry-${index}`, submissionId: `s-${index}`, createdAt: new Date(NOW.getTime() - index * DAY),
    }));
    seed.push(inquiryRecord({ id: "deleted", submissionId: "d", deletedAt: NOW }));
    const { handling } = setup(seed);

    const summary = await handling.unreadSummary();

    expect(summary.total).toBe(7);
    expect(await handling.unreadCount()).toBe(7);
    expect(summary.latest).toHaveLength(5);
    expect(summary.latest[0]).toEqual({ id: "inquiry-0", typeName: "接案合作", createdAt: NOW });
  });

  it("匯出依篩選分批取得全部資料，排除已刪除", async () => {
    const seed = Array.from({ length: 450 }, (_, index) => inquiryRecord({
      id: `inquiry-${String(index).padStart(3, "0")}`, submissionId: `s-${index}`,
    }));
    seed.push(inquiryRecord({ id: "deleted", submissionId: "d", deletedAt: NOW }));
    seed.push(inquiryRecord({ id: "declined", submissionId: "c", status: "DECLINED" }));
    const { handling } = setup(seed);

    const ids: string[] = [];
    for await (const row of handling.exportRows({ status: "UNREAD" })) ids.push(row.id);

    expect(new Set(ids).size).toBe(450);
    expect(ids).toHaveLength(450);
  });

  it("到期清除包含封存與已刪除資料，180 天整清除、差一毫秒保留", async () => {
    const { handling, rows } = setup([
      inquiryRecord({ id: "due", submissionId: "1", expiresAt: NOW }),
      inquiryRecord({ id: "due-deleted", submissionId: "2", expiresAt: NOW, deletedAt: NOW }),
      inquiryRecord({ id: "due-archived", submissionId: "3", expiresAt: NOW, status: "ARCHIVED" }),
      inquiryRecord({ id: "keep", submissionId: "4", expiresAt: new Date(NOW.getTime() + 1) }),
    ]);

    expect(await handling.purgeExpired(NOW)).toBe(3);
    expect([...rows.keys()]).toEqual(["keep"]);
    expect(await handling.lastPurgedAt()).toEqual(NOW);
  });
});
