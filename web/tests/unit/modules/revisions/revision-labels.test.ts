import { describe, expect, it } from "vitest";
import { REVISION_FIELD_LABELS, describeKeyedItems, formatRevisionValue } from "@/modules/revisions/domain/revision-labels";
import { REVISION_FIELDS } from "@/modules/revisions/fields";

const names = new Map([["hero", "主視覺"], ["about", "關於"]]);
const references = new Map([["c1", "技術"], ["p1", "文章甲"]]);

describe("變更紀錄的顯示文字", () => {
  it("可保存的欄位都有名稱，且不含憑證", () => {
    const fields = Object.values(REVISION_FIELDS).flat();
    expect(fields.filter((field) => !REVISION_FIELD_LABELS[field])).toEqual([]);
    expect(fields.filter((field) => /password|token|hash|secret|credential/i.test(field))).toEqual([]);
  });

  it("以文字呈現布林、空白與用途", () => {
    expect([formatRevisionValue("showLine", true), formatRevisionValue("siteName", ""), formatRevisionValue("purpose", "LIFE")])
      .toEqual(["是", "（空白）", "生活"]);
  });

  it.each([
    ["links", [{ label: "全部", href: "/blog" }, { label: "更多", href: "" }], "全部（/blog）、更多（預設網址）"],
    ["categoryIds", ["c1", "gone"], "技術、已刪除的項目"],
    ["postIds", ["p1"], "文章甲"],
    ["caseId", "p1", "文章甲"],
    ["caseId", "gone", "已刪除的項目"],
    ["permissionKeys", ["c1", "unknown:key"], "技術、unknown:key"],
    ["roleId", "p1", "文章甲"],
    ["purpose", "HIDDEN", "隱藏"],
    ["purpose", "OTHER", "OTHER"],
    ["links", [], "（空白）"],
    ["title", null, "（空白）"],
  ])("%s 的 %j 顯示為「%s」", (field, value, expected) => {
    expect(formatRevisionValue(field, value, references)).toBe(expected);
  });

  it("逐項列出不同的欄位與順序變動，相同的不列", () => {
    const revision = [{ key: "hero", title: "舊", enabled: true }, { key: "about", postIds: ["p1"] }];
    const current = [{ key: "about", postIds: [] }, { key: "hero", title: "新", enabled: true }];

    expect(describeKeyedItems("首頁區塊", revision, current, names, references)).toEqual([
      { label: "首頁區塊順序", revision: "主視覺、關於", current: "關於、主視覺" },
      { label: "主視覺：標題", revision: "舊", current: "新" },
      { label: "關於：指定文章", revision: "文章甲", current: "（空白）" },
    ]);
  });

  it("目前已沒有的項目以空白比較，沒有名稱時顯示識別鍵", () => {
    expect(describeKeyedItems("導覽", [{ key: "cases", label: "案例" }], [], names, references)).toEqual([
      { label: "導覽順序", revision: "cases", current: "" },
      { label: "cases：名稱", revision: "案例", current: "（空白）" },
    ]);
  });
});
