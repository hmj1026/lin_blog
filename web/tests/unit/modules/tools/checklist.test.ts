import { describe, expect, it } from "vitest";
import { checklistProgress } from "@/modules/tools/domain/checklist";

describe("清單完成度", () => {
  it("重要項目計兩分，提醒先列未完成的重要項目並保留各組順序", () => {
    const items = Array.from({ length: 8 }, (_, index) => ({ id: String(index), text: `項目${index}`, important: index < 4 }));
    expect(checklistProgress(items, ["0", "1"])).toEqual({ percentage: 33, reminders: [items[2], items[3], items[4], items[5], items[6], items[7]] });
  });
  it("空清單為零，重複及未知的勾選識別碼不增加分數", () => {
    expect(checklistProgress([], [])).toEqual({ percentage: 0, reminders: [] });
    expect(checklistProgress([{ id: "a", text: "甲", important: true }, { id: "b", text: "乙", important: false }], ["a", "a", "x"])).toMatchObject({ percentage: 67 });
  });
});
