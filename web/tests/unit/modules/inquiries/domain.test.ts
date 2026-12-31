import { describe, expect, it } from "vitest";
import { INQUIRY_STATUSES, INQUIRY_STATUS_LABELS, maskEmail, preselectTypeId, isExpiringSoon, typeInputErrors } from "@/modules/inquiries/client";
import { DAY, NOW } from "./memory-ports";

const types = [
  { id: "1", slug: "project", name: "接案合作", hint: null, fieldGroup: "PROJECT" as const },
  { id: "2", slug: "lecture", name: "講課邀約", hint: null, fieldGroup: "LECTURE" as const },
];

describe("Email 遮蔽", () => {
  it.each([
    ["visitor@example.test", "v***@example.test"],
    ["a@example.test", "***@example.test"],
    ["broken", "***"],
  ])("%s 顯示為 %s", (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });
});

describe("網址參數預選", () => {
  it.each([
    ["lecture", "2"],
    ["cooperation", "1"],
    ["missing", ""],
    [null, ""],
  ])("type=%s 預選 %s", (param, id) => {
    expect(preselectTypeId(param, types)).toBe(id);
  });
});

it("依處理順序提供五種合作聯絡狀態", () => {
  expect(INQUIRY_STATUSES).toEqual(["UNREAD", "READ", "REPLIED", "DECLINED", "ARCHIVED"]);
  expect(INQUIRY_STATUSES.map((status) => INQUIRY_STATUS_LABELS[status])).toEqual(["未讀", "處理中", "已回覆", "不合作", "封存"]);
});

describe("到期提醒", () => {
  it.each([
    ["UNREAD", 14, true],
    ["READ", 1, true],
    ["READ", 0, true],
    ["UNREAD", 0, true],
    ["UNREAD", 15, false],
    ["REPLIED", 1, false],
    ["DECLINED", 1, false],
    ["ARCHIVED", 1, false],
  ] as const)("%s 剩 %s 天時標示為 %s", (status, days, expected) => {
    expect(isExpiringSoon({ status, expiresAt: new Date(NOW.getTime() + days * DAY) }, NOW)).toBe(expected);
  });
});

describe("邀約類型欄位", () => {
  const valid = { name: "顧問諮詢", slug: "consulting", hint: "", enabled: true };

  it("接受合法值", () => {
    expect(typeInputErrors(valid)).toEqual({});
  });

  it.each([
    ["name", { name: " " }],
    ["name", { name: "字".repeat(51) }],
    ["slug", { slug: "" }],
    ["slug", { slug: "Has Space" }],
    ["slug", { slug: "-start" }],
    ["slug", { slug: "cooperation" }],
    ["slug", { slug: "a".repeat(51) }],
    ["hint", { hint: "字".repeat(201) }],
  ])("%s 不合法時指出欄位", (field, change) => {
    expect(Object.keys(typeInputErrors({ ...valid, ...change }))).toEqual([field]);
  });
});
