import { describe, expect, it } from "vitest";
import { planMergeUndo, type MergeSnapshot } from "@/modules/revisions/domain/merge";
import { changedFields, isRevisionResource, toSnapshot } from "@/modules/revisions/domain/revision";

describe("撤銷合併的規劃", () => {
  const merge: MergeSnapshot = {
    targetId: "target",
    deletedAt: "2026-12-25T00:00:00.000Z",
    posts: [
      { id: "only-source", before: ["source"] },
      { id: "both", before: ["source", "target"] },
      { id: "with-other", before: ["source", "other"] },
    ],
  };
  const plan = (current: Record<string, string[]>) => planMergeUndo("source", merge, new Map(Object.entries(current)));

  it("合併後沒有調整過的文章全部搬回；原本就屬於目標的保留目標", () => {
    expect(plan({ "only-source": ["target"], both: ["target"], "with-other": ["target", "other"] })).toEqual({
      moveBack: ["only-source", "both", "with-other"],
      leaveTarget: ["only-source", "with-other"],
      skipped: [],
    });
  });

  it.each([
    ["移除了目標", { "only-source": [] }],
    ["另外加了項目", { "only-source": ["target", "added"] }],
    ["換成別的項目", { "only-source": ["added"] }],
    ["文章已不在清單", {}],
  ])("合併後%s的文章略過", (_case, current) => {
    expect(plan(current as Record<string, string[]>)).toMatchObject({ moveBack: [], leaveTarget: [] });
    expect(plan(current as Record<string, string[]>).skipped).toContain("only-source");
  });
});

describe("變更紀錄的欄位", () => {
  it("只保存該項目允許的欄位，未定義的不寫入", () => {
    expect(toSnapshot("user", { email: "a@b.c", name: undefined, roleId: "r1", password: "雜湊" }))
      .toEqual({ email: "a@b.c", roleId: "r1" });
  });

  it("只列出舊紀錄有、且內容不同的欄位；巢狀內容以值比較", () => {
    const from = { sections: [{ key: "hero" }], navItems: [{ key: "blog", label: "文章" }] };
    expect(changedFields("homepage", from, { sections: [{ key: "hero" }], navItems: [] })).toEqual(["navItems"]);
    expect(changedFields("tag", { name: "舊" }, { name: "新", slug: "new" })).toEqual(["name"]);
  });

  it.each([["homepage", true], ["about", true], ["post", false], ["constructor", false]])("%s 是否支援變更紀錄：%s", (resource, expected) => {
    expect(isRevisionResource(resource)).toBe(expected);
  });
});

describe("工具的變更紀錄", () => {
  it("登錄工具並只保存代稱與內容", () => {
    expect(isRevisionResource("tool")).toBe(true);
    if (!isRevisionResource("tool")) throw new Error("工具尚未登錄");
    const content = { name: "工具", items: [{ id: "a", text: "項目", important: true }] };
    expect(toSnapshot("tool", { slug: "tool", content, id: "id", kind: "CHECKLIST", published: true, deletedAt: null }))
      .toEqual({ slug: "tool", content });
  });
});
