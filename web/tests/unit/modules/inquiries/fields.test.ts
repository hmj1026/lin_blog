import { describe, expect, it } from "vitest";
import {
  checkInquiryDetails, describeInquiryDetails, INQUIRY_DETAIL_FIELDS, INQUIRY_DETAIL_TEXT_LIMIT, inquiryFields, pickInquiryDetails, preselectContact,
  UNSURE_SERVICE, type PublicInquiryType,
} from "@/modules/inquiries/client";

const services = [{ id: "seo", name: "搜尋行銷" }, { id: "ads", name: "數位廣告" }];
const labels = (group: Parameters<typeof inquiryFields>[0]) =>
  inquiryFields(group).map((field) => [field.label, field.kind === "choice" ? field.options.map((option) => option.label) : field.kind]);

describe("各欄位組的欄位與選項", () => {
  it("接案、講課、體驗各有兩個欄位，無則沒有", () => {
    expect(labels("PROJECT")).toEqual([
      ["想詢問的服務", "service"],
      ["每月行銷預算", ["還沒決定", "3 萬元以下", "3–10 萬元", "10 萬元以上"]],
    ]);
    expect(labels("LECTURE")).toEqual([
      ["講題方向", ["AI 行銷應用", "SEO／AI 搜尋", "社群經營", "數位廣告"]],
      ["預計日期與人數", "text"],
    ]);
    expect(labels("EXPERIENCE")).toEqual([
      ["體驗類型", ["美食", "生活用品", "空間或活動", "其他"]],
      ["希望的合作形式", "text"],
    ]);
    expect(labels("NONE")).toEqual([]);
  });

  it("欄位名稱在各組之間不重複，匯出欄位才能一一對應", () => {
    expect(new Set(INQUIRY_DETAIL_FIELDS.map(({ key }) => key)).size).toBe(6);
  });
});

describe("檢查與保存", () => {
  it("只取該欄位組的欄位，去除前後空白與空值", () => {
    const input = { service: "seo", budget: "", schedule: " 3 月中，30 人 ", topic: "social", extra: "x" };

    expect(pickInquiryDetails("LECTURE", input)).toEqual({ topic: "social", schedule: "3 月中，30 人" });
    expect(pickInquiryDetails("NONE", input)).toEqual({});
  });

  it("服務保存識別碼與當時的名稱；全部留空時沒有明細", () => {
    expect(checkInquiryDetails("PROJECT", { service: "seo", budget: "30k-100k" }, services))
      .toEqual({ details: { service: "seo", serviceName: "搜尋行銷", budget: "30k-100k" }, errors: {}, serviceClosed: false });
    expect(checkInquiryDetails("PROJECT", { service: UNSURE_SERVICE }, [])).toMatchObject({ details: { service: UNSURE_SERVICE }, serviceClosed: false });
    expect(checkInquiryDetails("PROJECT", {}, services)).toEqual({ details: null, errors: {}, serviceClosed: false });
  });

  it("訪客不能自行指定服務名稱", () => {
    expect(checkInquiryDetails("PROJECT", { service: "seo", serviceName: "偽造" }, services).details).toEqual({ service: "seo", serviceName: "搜尋行銷" });
    expect(checkInquiryDetails("PROJECT", { serviceName: "偽造" }, services).details).toBeNull();
  });

  it.each([
    ["PROJECT", { budget: "free" }, "budget"],
    ["LECTURE", { topic: "toString" }, "topic"],
    ["LECTURE", { schedule: "字".repeat(INQUIRY_DETAIL_TEXT_LIMIT + 1) }, "schedule"],
    ["EXPERIENCE", { experienceType: "美食" }, "experienceType"],
    ["EXPERIENCE", { cooperation: "字".repeat(INQUIRY_DETAIL_TEXT_LIMIT + 1) }, "cooperation"],
  ] as const)("%s %j 指出欄位", (group, input, field) => {
    expect(Object.keys(checkInquiryDetails(group, input, services).errors)).toEqual([field]);
  });

  it("不在上架清單的服務視為目前未提供", () => {
    expect(checkInquiryDetails("PROJECT", { service: "gone" }, services).serviceClosed).toBe(true);
  });
});

describe("顯示中文名稱", () => {
  it("服務顯示送出當時的名稱，選項顯示中文，未填的不列出", () => {
    expect(describeInquiryDetails({ service: "seo", serviceName: "舊名稱", budget: "under-30k" })).toEqual([
      { key: "service", label: "想詢問的服務", value: "舊名稱" }, { key: "budget", label: "每月行銷預算", value: "3 萬元以下" },
    ]);
    expect(describeInquiryDetails({ service: UNSURE_SERVICE })).toEqual([{ key: "service", label: "想詢問的服務", value: "還不確定" }]);
    expect(describeInquiryDetails(null)).toEqual([]);
  });

  it("程式已移除的選項顯示代碼，不隱藏內容", () => {
    expect(describeInquiryDetails({ budget: "legacy" })).toMatchObject([{ value: "legacy" }]);
  });
});

describe("從網址預選類型與服務", () => {
  const type = (id: string, slug: string, fieldGroup: PublicInquiryType["fieldGroup"]) => ({ id, slug, name: slug, hint: null, fieldGroup });
  const types = [type("1", "lecture", "LECTURE"), type("2", "renamed", "PROJECT"), type("3", "consult", "PROJECT")];

  it.each([
    ["服務依固定識別碼選取，類型依欄位組而非代稱", { type: null, service: "ads" }, { typeId: "2", service: "ads", serviceClosed: false }],
    ["同時指定接案類型時採用該類型", { type: "consult", service: "ads" }, { typeId: "3", service: "ads", serviceClosed: false }],
    ["指定的類型不是接案時以服務為準", { type: "lecture", service: "ads" }, { typeId: "2", service: "ads", serviceClosed: false }],
    ["服務已下架或不存在時改為還不確定並提示", { type: null, service: "gone" }, { typeId: "2", service: UNSURE_SERVICE, serviceClosed: true }],
    ["沒有服務時照原本的類型預選", { type: "lecture", service: null }, { typeId: "1", service: "", serviceClosed: false }],
  ])("%s", (_label, params, expected) => {
    expect(preselectContact(params, types, services)).toEqual(expected);
  });

  it("沒有啟用中的接案類型時不預選", () => {
    expect(preselectContact({ type: null, service: "seo" }, [types[0]], services)).toEqual({ typeId: "", service: "", serviceClosed: false });
  });
});
