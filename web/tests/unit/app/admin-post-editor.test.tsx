import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PostEditorPage } from "@/components/admin/post-editor-page";

const state = vi.hoisted(() => ({ allowed: true, post: null as unknown, draft: null as unknown }));

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("404"); },
  redirect: (path: string) => { throw new Error(`redirect:${path}`); },
}));
vi.mock("@/lib/server/require-admin-page", () => ({ requireAdminPage: async () => (state.allowed ? ["posts:write"] : null) }));
vi.mock("@/components/admin/post-form", () => ({ AdminPostForm: () => null }));
vi.mock("@/lib/server-queries", () => ({
  postsQueries: {
    getPostById: async () => state.post,
    listActiveCategories: async () => [],
    listActiveTags: async () => [],
  },
  postDraftQueries: { get: async () => state.draft },
  industryQueries: {
    list: async () => [
      { id: "on", name: "啟用", enabled: true, deletedAt: null },
      { id: "off", name: "停用", enabled: false, deletedAt: null },
      { id: "gone", name: "刪除", enabled: true, deletedAt: new Date() },
    ],
  },
}));

const post = (patch: object) => ({
  id: "p1", type: "CASE", status: "DRAFT", categories: [], tags: [], updatedAt: new Date(), publishedAt: null,
  caseData: { industryId: "off", metrics: [], brandName: null, brandPublic: false, publishBlockedReason: null },
  ...patch,
});

describe("後台編輯頁", () => {
  beforeEach(() => {
    state.allowed = true;
    state.draft = null;
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(["UTC", "Asia/Taipei"])("伺服器時區為 %s 時，發佈時間欄位都是台北時間", async (zone) => {
    vi.stubEnv("TZ", zone);
    state.post = post({ publishedAt: new Date("2026-12-24T16:00:05.000Z") });
    const element = await PostEditorPage({ kind: "CASE", id: "p1" }) as { props: { initial: { publishedAt: string } } };

    expect(element.props.initial.publishedAt).toBe("2026-12-25T00:00:05");
  });

  it.each([
    ["CASE", "ARTICLE", "redirect:/admin/posts/p1"],
    ["ARTICLE", "CASE", "redirect:/admin/cases/p1"],
  ] as const)("以 %s 網址開啟 %s 內容時導向正確畫面", async (kind, type, expected) => {
    state.post = post({ type });
    await expect(PostEditorPage({ kind, id: "p1" })).rejects.toThrow(expected);
  });

  it("案例只能選啟用中的產業，目前使用的停用產業仍保留", async () => {
    state.post = post({});
    const element = await PostEditorPage({ kind: "CASE", id: "p1" }) as { props: { industries: unknown } };

    expect(element.props.industries).toEqual([{ id: "on", name: "啟用" }, { id: "off", name: "停用（已停用）" }]);
  });

  describe("公開中的內容", () => {
    const updatedAt = new Date("2026-12-01T00:00:00Z");
    const live = (patch = {}) => post({ status: "PUBLISHED", slug: "public", title: "公開標題", featured: true, updatedAt, ...patch });
    const content = {
      slug: "renamed", title: "變更標題", type: "CASE", categoryIds: ["c1"], tagIds: ["t1"], publishedAt: null,
      industryId: "gone", metrics: undefined, brandName: "品牌", brandPublic: true,
    };
    type Props = { initial: Record<string, unknown>; live?: Record<string, unknown>; industries: Array<{ id: string }> };
    const open = async () => (await PostEditorPage({ kind: "CASE", id: "p1" }) as { props: Props }).props;

    it("有未發布的變更時載入變更，並附上修訂號與公開版本", async () => {
      state.post = live({ caseData: { industryId: "on", metrics: [], unreadableMetrics: 2, brandName: null, brandPublic: false } });
      state.draft = { content, revision: 7, editorName: "阿明", updatedAt, basePublicUpdatedAt: updatedAt };
      const { initial, live: state_, industries } = await open();
      expect(initial).toMatchObject({ title: "變更標題", slug: "renamed", categoryIds: ["c1"], tagIds: ["t1"], industryId: "gone", unreadableMetrics: 2, brandName: "品牌" });
      expect(state_).toMatchObject({
        slug: "public", type: "CASE", publicRevision: updatedAt.getTime(), draft: { revision: 7, editorName: "阿明" },
        disclosure: { brandName: null, brandPublic: false },
      });
      expect(JSON.stringify(state_)).not.toContain("變更標題");
      expect(industries.map(({ id }) => id)).toContain("gone");
    });

    it("沒有變更時載入公開內容", async () => {
      state.post = live();
      const { initial, live: state_ } = await open();
      expect(initial.title).toBe("公開標題");
      expect(state_).toMatchObject({ draft: null });
    });

    it.each([["草稿", { status: "DRAFT" }], ["時間未到", { publishedAt: new Date("2099-01-01") }], ["排程", { status: "SCHEDULED" }]])(
      "%s維持直接儲存", async (_name, patch) => {
        state.post = live(patch);
        expect((await open()).live).toBeUndefined();
      });

    it("未公開的文章有殘留的變更時只附上狀態，畫面仍是文章目前的內容", async () => {
      state.post = live({ status: "DRAFT" });
      state.draft = { content, revision: 7, editorName: "阿明", updatedAt, basePublicUpdatedAt: updatedAt };
      const props = await open();
      expect(props).toMatchObject({ initial: { title: "公開標題" }, leftoverDraft: { revision: 7, editorName: "阿明" } });
      expect(props.live).toBeUndefined();
      expect(JSON.stringify(props)).not.toContain("變更標題");
    });
  });

  it("新增案例預設類型為案例", async () => {
    state.post = null;
    const element = await PostEditorPage({ kind: "CASE" }) as { props: { mode: string; initial: { type: string } } };

    expect(element.props).toMatchObject({ mode: "create", initial: { type: "CASE" } });
  });

  it("沒有權限時不讀取內容", async () => {
    state.allowed = false;
    const element = await PostEditorPage({ kind: "CASE", id: "p1" }) as { type: { name: string } };

    expect(element.type.name).toBe("AdminAccessDenied");
  });
});
