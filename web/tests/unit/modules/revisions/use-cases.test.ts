import { describe, expect, it, vi } from "vitest";
import { NEWSLETTER_SECTION_FIELDS } from "@/modules/newsletter/client";
import type { ResourceAdapter, RevisionDetail } from "@/modules/revisions/application/ports";
import { createRevisionsUseCases } from "@/modules/revisions/application/use-cases";
import type { Snapshot } from "@/modules/revisions/domain/revision";

const by = { actorId: "editor" };
const summary = { id: 7, kind: "UPDATE", actor: "小林", createdAt: new Date(0) } as const;

function setup(snapshot: Snapshot, current: Snapshot, kind: RevisionDetail["kind"] = "UPDATE") {
  const update = vi.fn<ResourceAdapter["update"]>();
  const adapter: ResourceAdapter = { current: async () => current, update };
  const useCases = createRevisionsUseCases({
    repository: { list: async () => [], get: async () => ({ ...summary, kind, snapshot }) },
    getResource: () => adapter,
    draftPermissions: ["pages:draft"],
    newsletterFields: NEWSLETTER_SECTION_FIELDS,
    itemLabels: { sections: new Map([["about", "關於"]]), navItems: new Map([["about", "/about"]]) },
  });
  return { ...useCases, adapter, update };
}

describe("比較與還原變更紀錄", () => {
  it("比較略過兩邊皆空白的差異，還原仍寫入空字串且保留新增欄位", async () => {
    const { describeRevision, restoreRevision, update } = setup(
      { title: "舊", seoTitle: "", removed: "已移除" }, { title: "新", seoTitle: null, published: true, secret: "不寫入" },
    );
    expect(await describeRevision("collaboration", "default", 7)).toEqual({
      ...summary, changes: [{ label: "標題", revision: "舊", current: "新" }],
    });
    expect(await restoreRevision("collaboration", "default", 7, by)).toEqual({ fields: ["title", "seoTitle"], audit: {} });
    expect(update).toHaveBeenCalledWith("default", { title: "舊", seoTitle: "", published: true }, { ...by, kind: "RESTORE" }, {});
  });

  it("升級舊首頁後，合併查詢兩版引用，並區分同名的區塊與導覽", async () => {
    const { adapter, describeRevision } = setup({ legacy: true }, {
      sections: [{ key: "about", postIds: ["p2"], caseId: "case" }], navItems: [{ key: "about", label: "新" }],
    });
    adapter.upgrade = () => ({
      sections: [{ key: "about", postIds: ["p1"], caseId: "case" }], navItems: [{ key: "about", label: "舊" }],
    });
    adapter.names = vi.fn(async () => new Map([["p1", "甲"], ["p2", "乙"]]));
    expect((await describeRevision("homepage", "default", 7)).changes).toEqual([
      { label: "關於：指定文章", revision: "甲", current: "乙" },
      { label: "/about：名稱", revision: "舊", current: "新" },
    ]);
    expect(adapter.names).toHaveBeenCalledWith(["p1", "case", "p2"], false, []);
  });

  it("服務項目依識別碼逐項比較，困擾、流程與案例以名稱說明", async () => {
    const service = (id: string, name: string, enabled = true) => ({ id, name, summary: "說明", items: ["甲"], enabled });
    const { adapter, describeRevision } = setup({
      services: [service("a", "舊名"), service("b", "廣告")], concerns: [{ text: "沒方向", serviceId: "a" }], caseId: "case", steps: [],
    }, {
      services: [service("b", "廣告", false), service("a", "新名")], concerns: [{ text: "沒方向", serviceId: "b" }], caseId: "",
      steps: [{ title: "了解需求", description: "說明目標" }],
    });
    adapter.names = vi.fn(async () => new Map([["case", "案例標題"]]));
    expect((await describeRevision("services", "default", 7)).changes).toEqual([
      { label: "你的困擾", revision: "沒方向（舊名）", current: "沒方向（廣告）" },
      { label: "服務順序", revision: "新名、廣告", current: "廣告、新名" },
      { label: "新名：名稱", revision: "舊名", current: "新名" },
      { label: "廣告：上架", revision: "是", current: "否" },
      { label: "案例", revision: "案例標題", current: "（空白）" },
      { label: "合作流程", revision: "（空白）", current: "了解需求（說明目標）" },
    ]);
    expect(adapter.names).toHaveBeenCalledWith(["case"], false, []);
  });

  it.each(NEWSLETTER_SECTION_FIELDS)("變更 %s 時預設拒絕，無權限也不寫入", async (field) => {
    const { restoreRevision, update } = setup({ [field]: "舊" }, { [field]: "新" });
    const denied = { missingPermission: "subscribers:configure" };
    expect(await restoreRevision("site-settings", "default", 7, by)).toEqual(denied);
    expect(await restoreRevision("site-settings", "default", 7, by, { canConfigureNewsletter: async () => false })).toEqual(denied);
    expect(update).not.toHaveBeenCalled();
  });

  it("未變動訂閱欄位時不檢查額外權限，也不寫入舊值", async () => {
    const { restoreRevision, update } = setup({ siteName: "舊", showNewsletter: false }, {
      siteName: "新", showNewsletter: false, newsletterTitle: "保留", newsletterEmailEnabled: true,
    });
    const canConfigureNewsletter = vi.fn(async () => false);
    await restoreRevision("site-settings", "default", 7, by, { canConfigureNewsletter });
    expect(canConfigureNewsletter).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith("default", { siteName: "舊" }, { ...by, kind: "RESTORE" }, {});
  });

  it.each([true, async () => true])("取得訂閱權限後只寫入有變動的訂閱欄位（%s）", async (canConfigureNewsletter) => {
    const { restoreRevision, update } = setup(
      { showNewsletter: true, newsletterTitle: "舊", newsletterDesc: "相同" },
      { showNewsletter: false, newsletterTitle: "新", newsletterDesc: "相同" },
    );
    await restoreRevision("site-settings", "default", 7, by, { canConfigureNewsletter });
    expect(update).toHaveBeenCalledWith("default", { showNewsletter: true, newsletterTitle: "舊" }, { ...by, kind: "RESTORE" }, {});
  });

  it("合併紀錄不能比較或還原，即使來源已刪除也提示到垃圾桶撤銷", async () => {
    const { adapter, describeRevision, restoreRevision, update } = setup({}, {}, "MERGE");
    const error = { status: 400, message: "合併紀錄請在垃圾桶撤銷" };
    adapter.current = async () => undefined;
    await expect(describeRevision("tag", "tag1", 7)).rejects.toMatchObject(error);
    await expect(restoreRevision("tag", "tag1", 7, by)).rejects.toMatchObject(error);
    expect(update).not.toHaveBeenCalled();
  });

  it("還原使用者時只寫入允許的欄位，稽核保留角色變動方向", async () => {
    const { restoreRevision, update } = setup({ roleId: "舊", password: "雜湊" }, { roleId: "新", email: "a@example.com" });
    expect(await restoreRevision("user", "u1", 7, by)).toEqual({ fields: ["roleId"], audit: { fromRoleId: "新", toRoleId: "舊" } });
    expect(update).toHaveBeenCalledWith("u1", { roleId: "舊", email: "a@example.com" }, { ...by, kind: "RESTORE" }, {});
  });
});

describe("工具變更紀錄的權限", () => {
  it("工具使用文章寫入權限", async () => {
    const { getResourcePolicy } = setup({}, {});
    const { isRevisionResource } = await import("@/modules/revisions/domain/revision");
    expect(isRevisionResource("tool")).toBe(true);
    if (!isRevisionResource("tool")) throw new Error("工具尚未登錄");
    expect(getResourcePolicy("tool")).toMatchObject({ permission: "posts:write" });
  });
});

it("工具比較會查詢新舊版本指定的文章", async () => {
  const content = (postId: string) => ({ content: { next: { type: "post", postId } } });
  const { adapter, describeRevision } = setup(content("old"), content("new"));
  adapter.names = vi.fn(async () => new Map());
  await describeRevision("tool", "tool", 7);
  expect(adapter.names).toHaveBeenCalledWith(["old", "new"], false, []);
});
