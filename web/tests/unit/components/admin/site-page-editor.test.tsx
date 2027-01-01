/** 合作邀約草稿：儲存格式、前台啟用狀態與發布前的說明。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupUser, useAutosaveClock } from "../../helpers/autosave-clock";
import { CollaborationEditor } from "@/components/admin/content-editor/fixed-page-editor";
import type { SitePageRecord } from "@/modules/site-pages";
import { sitePageSchema } from "@/modules/site-pages/schema";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }));
vi.mock("@/components/admin/post-form/content-editor-field", () => ({ ContentEditorField: () => null }));

const AUTOSAVE = { timeout: 3000 };
const DRAFT = "/api/page-drafts/collaboration";
const send = vi.fn();
const meta = { revision: 1, editorName: "小編", updatedAt: "2026-12-31T00:00:00.000Z" };
const page = (values: object) => sitePageSchema.parse({ title: "標題", content: "提案", ...values }) as SitePageRecord;

function setup({ published = {}, draft, canPublish = true }: { published?: object; draft?: object; canPublish?: boolean } = {}) {
  render(<CollaborationEditor initial={page(published)} canPublish={canPublish} publicRevision={2}
    draft={draft ? { ...meta, content: page({ ...published, ...draft }) } : null} />);
  return setupUser();
}
const publishes = () => send.mock.calls.filter(([url]) => url === `${DRAFT}/publish`);

useAutosaveClock();
beforeEach(() => {
  vi.clearAllMocks();
  send.mockImplementation(async (url: string) =>
    Response.json({ success: true, data: url.endsWith("/publish") ? { publicRevision: 3 } : meta }));
  vi.stubGlobal("fetch", send);
});
afterEach(() => vi.unstubAllGlobals());

describe("合作邀約草稿編輯", () => {
  it("修改自動儲存到草稿，不直接改公開內容", async () => {
    setup({ published: { title: "" } });
    fireEvent.change(screen.getByLabelText("標題"), { target: { value: "來信" } });
    fireEvent.change(screen.getByLabelText("SEO 標題"), { target: { value: "提案方式" } });
    fireEvent.change(screen.getByLabelText("SEO 說明"), { target: { value: "合作" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "前台啟用此頁" }));

    expect(await screen.findByText("草稿已儲存", {}, AUTOSAVE)).toBeVisible();
    expect(send.mock.calls.map(([url]) => url)).toEqual([DRAFT]);
    expect(JSON.parse(send.mock.calls[0][1].body).content).toEqual({
      title: "來信", content: "提案", seoTitle: "提案方式", seoDescription: "合作", published: true,
      allowRawHtml: false, showRawHtmlToc: false,
    });
  });

  it("SEO 說明提示留空時的實際結果", () => {
    setup();
    expect(screen.getByLabelText("SEO 說明")).toHaveAttribute("placeholder", expect.stringContaining("留空時不提供說明"));
  });

  it("只有草稿權限時沒有發布按鈕，仍可捨棄", () => {
    setup({ draft: { title: "新標題" }, canPublish: false });
    expect(screen.queryByRole("button", { name: "發布" })).toBeNull();
    expect(screen.getByText("發布需由管理者執行。")).toBeVisible();
    expect(screen.getByRole("button", { name: "捨棄草稿" })).toBeEnabled();
  });

  it("只改內容時直接發布，不另外確認，並重新讀取公開內容供下次比對", async () => {
    const user = setup({ draft: { title: "新標題" } });
    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(await screen.findByText("已發布")).toBeVisible();
    expect(publishes()).toHaveLength(1);
    expect(refresh).toHaveBeenCalled();
  });

  it.each([
    ["啟用", false, true, /\/collaboration.*公開/],
    ["下架", true, false, /下架.*訪客看不到.*合作聯絡頁已發布時.*\/contact/],
  ])("%s時先說明影響，確認後才發布", async (_name, before, after, notice) => {
    const user = setup({ published: { published: before }, draft: { published: after } });
    await user.click(screen.getByRole("button", { name: "發布" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(notice);
    expect(dialog).not.toHaveTextContent("SEO");
    expect(publishes()).toHaveLength(0);

    await user.click(within(dialog).getByRole("button", { name: "確認發布" }));
    await waitFor(() => expect(publishes()).toHaveLength(1));
  });

  it("搜尋文字改變時列出舊值與新值", async () => {
    const user = setup({ published: { seoTitle: "舊標題" }, draft: { seoTitle: null, seoDescription: "新說明" } });
    await user.click(screen.getByRole("button", { name: "發布" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("SEO 標題：「舊標題」改為（留空）");
    expect(dialog).toHaveTextContent("SEO 說明：（留空）改為「新說明」");
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(publishes()).toHaveLength(0);
  });
});
