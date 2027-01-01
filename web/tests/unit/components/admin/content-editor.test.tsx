/** 四種內容共用編輯頁：操作位置與名稱、各類型顯示的欄位、衝突狀態。 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useAutosaveClock } from "../../helpers/autosave-clock";
import { AboutEditor, CollaborationEditor } from "@/components/admin/content-editor/fixed-page-editor";
import { AdminPostForm } from "@/components/admin/post-form";
import type { SitePageRecord } from "@/modules/site-pages";
import { sitePageSchema } from "@/modules/site-pages/schema";
import { fetchMock, mockInitial } from "./post-form/fixtures";
import { preloadEditor } from "./post-form/preload-editor";

vi.mock("next/navigation", async () => (await import("./post-form/mocks")).navigationMock);
vi.mock("@/components/admin/tiptap-editor", async () => (await import("./post-form/mocks")).tiptapEditorMock);
vi.mock("@/components/admin/post-form/cover-uploader", async () => (await import("./post-form/mocks")).coverUploaderMock);

const AUTOSAVE = { timeout: 3000 };
const draft = { revision: 4, editorName: "阿明", updatedAt: "2026-12-31T00:00:00.000Z" };
const about = {
  aboutTitle: "標題", aboutContent: "<p>內文</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false,
  aboutSeoTitle: null, aboutSeoDescription: null, aboutHideTitle: false,
  aboutExcerpt: null, aboutPortrait: null, aboutPortraitAlt: null,
};
const collaboration = sitePageSchema.parse({ title: "標題", content: "<p>內文</p>" }) as SitePageRecord;
const post = (type: "ARTICLE" | "CASE") => (
  <AdminPostForm mode="edit" postId="p1" categories={[]} tags={[]}
    initial={{ ...mockInitial, type, title: "標題", slug: "slug", excerpt: "摘要", content: "<p>內文</p>", status: "PUBLISHED" }}
    live={{ slug: "slug", type, publicRevision: 1, draft, disclosure: { metrics: [], casePeriod: null, brandName: null, brandPublic: false } }} />
);
const EDITORS = {
  文章: post("ARTICLE"),
  案例: post("CASE"),
  關於我: <AboutEditor initial={about} draft={{ ...draft, content: about }} publicRevision={1} canPublish />,
  合作邀約: <CollaborationEditor initial={collaboration} draft={{ ...draft, content: collaboration }} publicRevision={1} canPublish />,
};
type Kind = keyof typeof EDITORS;

/** 只屬於部分類型的欄位。 */
const FIELDS: Record<string, Kind[]> = {
  "Slug（網址）": ["文章", "案例"],
  摘要: ["文章", "案例", "關於我"],
  人物圖片替代文字: ["關於我"],
  類型: ["文章", "案例"],
  封面替代文字: ["文章", "案例"],
  品牌名稱: ["案例"],
  隱藏頁面標題區: ["關於我"],
  前台啟用此頁: ["合作邀約"],
};
const kinds = Object.keys(EDITORS) as Kind[];

beforeAll(preloadEditor);
useAutosaveClock();
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("共用的編輯頁", () => {
  it.each(kinds)("%s的主要操作在頂列，名稱與順序相同", (kind) => {
    render(EDITORS[kind]);
    const bar = within(screen.getByTestId("post-form-action-bar"));
    const names = [...bar.queryAllByRole("button"), bar.getByRole("link")]
      .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
      .map((element) => element.textContent);

    expect(names).toEqual(["預覽", "變更紀錄", "返回列表", "儲存"]);
  });

  it.each(kinds)("%s在頂列下方顯示狀態、捨棄與發布", (kind) => {
    render(EDITORS[kind]);
    expect(screen.getByText("有未發布的變更")).toBeVisible();
    expect(screen.getByRole("button", { name: /^捨棄(變更|草稿)$/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: "發布" })).toBeEnabled();
  });

  it.each(kinds)("%s只顯示適用的欄位", (kind) => {
    render(EDITORS[kind]);
    expect(screen.getByLabelText("標題")).toHaveValue("標題");
    expect(screen.getByRole("radiogroup", { name: "編輯模式" })).toBeVisible();
    for (const [label, owners] of Object.entries(FIELDS)) {
      expect(screen.queryAllByLabelText(label), label).toHaveLength(owners.includes(kind) ? 1 : 0);
    }
  });

  it.each(["關於我", "合作邀約"] as const)("%s沒有刪除", (kind) => {
    render(EDITORS[kind]);
    expect(screen.queryByRole("button", { name: /刪除/ })).toBeNull();
  });

  it.each(kinds)("%s遇到衝突時保留輸入，提供載入最新或以我的內容取代，且不能發布", async (kind) => {
    fetchMock.mockImplementation(async () => Response.json({ success: false, message: "已被其他人修改" }, { status: 412 }));
    render(EDITORS[kind]);
    fireEvent.change(screen.getByLabelText("標題"), { target: { value: "我的標題" } });

    expect(await screen.findByRole("button", { name: /^載入最新(變更|草稿)$/ }, AUTOSAVE)).toBeEnabled();
    expect(screen.getByRole("button", { name: "以我的內容取代" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "發布" })).toBeDisabled();
    expect(screen.getByLabelText("標題")).toHaveValue("我的標題");
  });
});
