import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { conflict } from "@/lib/errors";
import { pageDraftUseCases } from "@/modules/page-drafts";
import { DuplicateTaxonomySlug, postsUseCases } from "@/modules/posts";
import { DuplicateRoleKey } from "@/modules/security-admin";
import { revisionResources } from "@/modules/revisions/infrastructure/resources";
import { securityAdminUseCases } from "@/modules/security-admin";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";
import { sitePagesUseCases } from "@/modules/site-pages";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { toolPublicQueries, toolsUseCases } from "@/modules/tools";
import { uniqueConflict } from "../../helpers/unique-conflict";

describe("變更紀錄的資源介接", () => {
  beforeEach(() => {
    vi.spyOn(toolsUseCases, "listAdmin").mockResolvedValue([]);
    vi.spyOn(toolPublicQueries, "list").mockResolvedValue([]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("首頁指定的工具以名稱比較；沒有文章權限時不透露未上架工具的名稱", async () => {
    vi.spyOn(postsUseCases, "listActiveCategories").mockResolvedValue([]);
    vi.spyOn(postsUseCases, "listActiveFeaturedPostMetadata").mockResolvedValue([]);
    vi.spyOn(sitePagesUseCases, "getServices").mockResolvedValue({ services: [] } as never);
    // 有未發布草稿時，listAdmin 給的是草稿名稱
    vi.spyOn(toolsUseCases, "listAdmin").mockResolvedValue([
      { id: "a", published: true, content: { name: "草稿改名" } }, { id: "b", published: false, content: { name: "籌備中" } },
    ] as never);
    vi.spyOn(toolPublicQueries, "list").mockResolvedValue([{ id: "a", content: { name: "試算器" } }] as never);
    const { names, describe } = revisionResources.getResource("homepage");
    const extras = (toolIds: string[]) => ({ sectionExtras: { tools: { toolIds } } });

    expect(describe!("sectionExtras", extras(["a", "b", "gone"]), extras([]), await names!([], false))).toEqual([{
      label: "區塊「行銷工具箱」：顯示的工具", revision: "試算器、未公開的工具、已刪除的工具", current: "最新上架的工具",
    }]);
    expect((await names!([], true)).get("b")).toBe("籌備中");
  });

  it("沒有文章權限時遮蔽草稿與未到發布時間的標題", async () => {
    const base = { type: "ARTICLE", status: "PUBLISHED", publishedAt: null, deletedAt: null } as const;
    vi.spyOn(postsUseCases, "listActiveCategories").mockResolvedValue([]);
    vi.spyOn(postsUseCases, "listActiveFeaturedPostMetadata").mockResolvedValue([
      { ...base, id: "1", title: "公開" },
      { ...base, id: "2", title: "草稿", status: "DRAFT" },
      { ...base, id: "3", title: "排程", publishedAt: new Date("2999-01-01") },
    ]);
    vi.spyOn(sitePagesUseCases, "getServices").mockResolvedValue({ services: [] } as never);
    const { names } = revisionResources.getResource("homepage");
    const ids = ["1", "2", "3"];
    expect(await names!(ids, false)).toEqual(new Map([["1", "公開"], ["2", "未公開的文章"], ["3", "未公開的文章"]]));
    expect(await names!(ids, true)).toEqual(new Map([["1", "公開"], ["2", "草稿"], ["3", "排程"]]));
  });

  it("首頁指定的服務以服務名稱比較", async () => {
    vi.spyOn(postsUseCases, "listActiveCategories").mockResolvedValue([]);
    vi.spyOn(postsUseCases, "listActiveFeaturedPostMetadata").mockResolvedValue([]);
    vi.spyOn(sitePagesUseCases, "getServices").mockResolvedValue({ services: [{ id: "a", name: "顧問" }] } as never);
    const { names, describe } = revisionResources.getResource("homepage");
    const extras = (serviceIds: string[]) => ({ sectionExtras: { services: { serviceIds } } });

    expect(describe!("sectionExtras", extras(["a", "gone"]), extras([]), await names!([], false))).toEqual([{
      label: "區塊「專業服務」：顯示的服務", revision: "顧問、已刪除的服務", current: "依服務頁順序",
    }]);
  });

  it("較早儲存的首頁草稿補齊後來加入的區塊與導覽再比較，不列出假的差異", async () => {
    vi.spyOn(siteSettingsUseCases, "getDefault").mockResolvedValue(null);
    vi.spyOn(siteAppearanceUseCases, "getHomepage").mockResolvedValue(DEFAULT_HOMEPAGE);
    vi.spyOn(siteAppearanceUseCases, "getLayoutContent").mockResolvedValue({ layout: "CLASSIC", arrangements: {}, sectionExtras: {}, placements: {} });
    const content = {
      sections: DEFAULT_HOMEPAGE.sections.filter(({ key }) => key !== "cases"),
      navItems: DEFAULT_HOMEPAGE.navItems.filter(({ key }) => key !== "services"),
    };
    vi.spyOn(pageDraftUseCases, "get").mockResolvedValue({ content, revision: 1, editorName: null, updatedAt: new Date() } as never);
    expect(await revisionResources.getResource("homepage").current("default")).toMatchObject(DEFAULT_HOMEPAGE);
  });

  it("讀取設定時若首次建立遇到唯一鍵衝突，也不傳出資料庫錯誤", async () => {
    vi.spyOn(siteSettingsUseCases, "getOrCreateDefault").mockRejectedValue({ code: "P2002", meta: uniqueConflict("SiteSetting", "key") });
    await expect(revisionResources.getResource("site-settings").current("default")).rejects.toMatchObject({
      status: 409, message: "還原的資料與其他項目重複，請先修改該項目再還原",
    });
  });

  it("只有代稱重複時才顯示要還原的代稱，其他衝突完整保留", async () => {
    const other = conflict("其他衝突");
    vi.spyOn(postsUseCases, "updateCategory").mockRejectedValueOnce(new DuplicateTaxonomySlug("分類")).mockRejectedValueOnce(other);
    const adapter = revisionResources.getResource("category");
    const update = () => adapter.update("id", { slug: "old" }, { actorId: "u1" }, {});
    await expect(update()).rejects.toMatchObject({ status: 409, message: expect.stringContaining("網址代稱「old」已被其他項目") });
    await expect(update()).rejects.toBe(other);
  });

  it("角色代稱重複時顯示要還原的識別鍵", async () => {
    vi.spyOn(securityAdminUseCases, "updateRole").mockRejectedValue(new DuplicateRoleKey("舊角色"));
    await expect(revisionResources.getResource("role").update("id", { key: "OLD" }, { actorId: "u1" }, {})).rejects.toMatchObject({
      status: 409, message: expect.stringContaining("識別鍵「OLD」"),
    });
  });

  it.each([
    ["role", "updateRole", "key", "識別鍵「重複」"],
    ["user", "updateUser", "email", "Email「重複」"],
    ["user", "updateUser", "unknown", "還原的資料與其他項目重複"],
  ] as const)("將 %s 的 %s 唯一鍵衝突轉成可顯示的訊息（%s）", async (resource, method, field, message) => {
    vi.spyOn(securityAdminUseCases, method).mockRejectedValue({ code: "P2002", meta: uniqueConflict("User", field) });
    const adapter = revisionResources.getResource(resource);
    await expect(adapter.update("id", { [field]: "重複" }, { actorId: "u1" }, {})).rejects.toMatchObject({
      status: 409, message: expect.stringContaining(message),
    });
  });
});

it("工具變更紀錄顯示文章標題，找不到時顯示已刪除", async () => {
  const adapter = revisionResources.getResource("tool");
  vi.spyOn(postsUseCases, "listActiveFeaturedPostMetadata").mockResolvedValue([
    { id: "p1", title: "文章標題", type: "ARTICLE", status: "PUBLISHED", publishedAt: null, deletedAt: null },
  ] as never);
  const names = await adapter.names!(["p1", "gone"], true);
  const content = (postId: string) => ({ content: { next: { type: "post", postId } } });
  expect(adapter.describe!("content", content("p1"), content("gone"), names)).toEqual([{
    label: "工具內容", revision: "下一步：文章：文章標題", current: "下一步：文章：已刪除的文章",
  }]);
  vi.restoreAllMocks();
});
