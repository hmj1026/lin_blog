import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PostEditorPage } from "@/components/admin/post-editor-page";

const state = vi.hoisted(() => ({ allowed: true, post: null as unknown }));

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
