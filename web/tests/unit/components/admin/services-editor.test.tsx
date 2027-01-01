/** 服務項目頁草稿：固定識別碼、排序、下架、困擾對應與發布前檢查。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupUser, useAutosaveClock } from "../../helpers/autosave-clock";
import { FEATURED_CASE_CODE } from "@/lib/errors";
import { ServicesEditor } from "@/components/admin/services/services-editor";
import { servicesPageSchema, type ServicesPage } from "@/modules/site-pages/client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const AUTOSAVE = { timeout: 3000 };
const DRAFT = "/api/page-drafts/services";
const send = vi.fn();
const meta = { revision: 1, editorName: "小編", updatedAt: "2026-12-31T00:00:00.000Z" };
const service = (id: string, name: string, patch: object = {}) => ({ id, name, summary: "說明", items: ["項目"], enabled: true, ...patch });
const page = (patch: object = {}) => servicesPageSchema.parse({
  title: "服務", concerns: [{ text: "沒有方向", serviceId: "a" }], services: [service("a", "策略"), service("b", "廣告")],
  steps: [{ title: "了解需求", description: "" }, { title: "提出方案", description: "" }], ...patch,
});

function setup({ published = page(), draft }: { published?: ServicesPage; draft?: ServicesPage } = {}) {
  const editor = (initial: ServicesPage) => (
    <ServicesEditor initial={initial} canPublish publicRevision={2} cases={[{ id: "case-1", title: "公開案例" }]}
      draft={draft ? { ...meta, content: draft } : null} />
  );
  const { rerender } = render(editor(published));
  /** 模擬重新讀取後公開內容已更新。 */
  return Object.assign(setupUser(), { publicChanged: (next: ServicesPage) => rerender(editor(next)) });
}
/** 最後一次自動儲存送出的內容。 */
async function saved(): Promise<ServicesPage> {
  await screen.findByText("草稿已儲存", {}, AUTOSAVE);
  const [, init] = send.mock.calls.filter(([url]) => url === DRAFT).at(-1)!;
  return JSON.parse(init.body).content;
}
const publishes = () => send.mock.calls.filter(([url]) => url === `${DRAFT}/publish`);
const card = (name: string) => within(screen.getByRole("group", { name: new RegExp(name) }));

useAutosaveClock();
beforeEach(() => {
  vi.clearAllMocks();
  send.mockImplementation(async (url: string) => Response.json({
    success: true,
    data: url.endsWith("/publish") ? { publicRevision: 3 } : url === "/api/service-ids" ? { id: "server-id" } : meta,
  }));
  vi.stubGlobal("fetch", send);
});
afterEach(() => vi.unstubAllGlobals());

describe("服務項目編輯", () => {
  it("改名與調整順序後，識別碼與困擾的對應不變", async () => {
    const user = setup();
    fireEvent.change(card("策略").getByLabelText("名稱"), { target: { value: "品牌策略" } });
    await user.click(screen.getByRole("button", { name: "下移品牌策略" }));
    const content = await saved();
    expect(content.services.map(({ id, name }) => [id, name])).toEqual([["b", "廣告"], ["a", "品牌策略"]]);
    expect(content.concerns).toEqual([{ text: "沒有方向", serviceId: "a" }]);
  });

  it("只用鍵盤也能調整合作流程的順序，焦點留在同一步", async () => {
    const user = setup();
    screen.getByRole("button", { name: "下移了解需求" }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "上移了解需求" })).toHaveFocus();
    expect((await saved()).steps.map(({ title }) => title)).toEqual(["提出方案", "了解需求"]);
  });

  it("新增的服務使用伺服器產生的識別碼，尚未發布前可以移除", async () => {
    const user = setup();
    await user.click(screen.getByRole("button", { name: "新增服務" }));
    const added = await screen.findByRole("group", { name: /第 3 項/ });
    expect(within(added).getByLabelText("名稱")).toHaveFocus();
    expect((await saved()).services[2]).toMatchObject({ id: "server-id", enabled: true });
    await user.click(within(added).getByRole("button", { name: /移除/ }));
    expect(screen.queryByRole("group", { name: /第 3 項/ })).toBeNull();
  });

  it("取得識別碼失敗時說明原因，不新增服務", async () => {
    const user = setup();
    send.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await user.click(screen.getByRole("button", { name: "新增服務" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("無法新增服務");
    expect(screen.queryByRole("group", { name: /第 3 項/ })).toBeNull();
  });

  it("發布過的服務只能下架，不能移除；舊草稿少了它時補回並標為下架", () => {
    setup({ draft: page({ services: [service("a", "策略")] }) });
    expect(card("廣告").getByRole("checkbox", { name: "上架" })).not.toBeChecked();
    expect(card("策略").queryByRole("button", { name: /移除/ })).toBeNull();
    expect(card("廣告").queryByRole("button", { name: /移除/ })).toBeNull();
  });

  it("困擾指向已下架的服務時不送出，說明原因並移到該欄位", async () => {
    const user = setup({ draft: page({ services: [service("a", "策略", { enabled: false }), service("b", "廣告")] }) });
    await user.click(screen.getByRole("button", { name: "發布" }));
    const select = screen.getByLabelText("對應的服務");
    expect(select).toHaveFocus();
    expect(select).toHaveAccessibleDescription(/已下架/);
    expect(publishes()).toHaveLength(0);
  });

  it("所有服務都下架時不能公開頁面", async () => {
    const user = setup({ draft: page({ concerns: [], services: [service("a", "策略", { enabled: false }), service("b", "廣告", { enabled: false })], published: true }) });
    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(screen.getByRole("checkbox", { name: "前台啟用此頁" })).toHaveFocus();
    expect(screen.getByText(/沒有上架中的服務/)).toBeVisible();
    expect(publishes()).toHaveLength(0);
  });

  it("發布前列出公開狀態、下架的服務與搜尋文字的改變，確認後才發布", async () => {
    const user = setup({
      published: page({ published: true }),
      draft: page({ published: false, services: [service("a", "策略"), service("b", "廣告", { enabled: false })], seoTitle: "新標題" }),
    });
    await user.click(screen.getByRole("button", { name: "發布" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(/\/services.*404/);
    expect(dialog).toHaveTextContent("下架服務：廣告");
    expect(dialog).toHaveTextContent("SEO 標題：（留空）改為「新標題」");
    expect(publishes()).toHaveLength(0);
    await user.click(within(dialog).getByRole("button", { name: "確認發布" }));
    await waitFor(() => expect(publishes()).toHaveLength(1));
  });

  it("確認框同時列出其他會變更的項目", async () => {
    const user = setup({
      published: page(),
      draft: page({ seoTitle: "新標題", title: "新的頁面標題", intro: "新說明", concerns: [], services: [service("a", "新策略"), service("b", "廣告")] }),
    });
    await user.click(screen.getByRole("button", { name: "發布" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(/其他修改：標題、說明/);
    expect(dialog).toHaveTextContent("服務內容");
  });

  it("他人剛發布了新服務時，覆寫確認列出它會下架", async () => {
    const user = setup({ draft: page({ title: "我的標題" }) });
    send.mockResolvedValueOnce(Response.json({ success: false, message: "公開內容已經更新" }, { status: 428, headers: { "X-Public-Revision": "9" } }));
    await user.click(screen.getByRole("button", { name: "發布" }));
    const dialog = await screen.findByRole("dialog", { name: "公開內容已更新" });
    user.publicChanged(page({ services: [service("a", "策略"), service("b", "廣告"), service("c", "他人新增")] }));
    expect(dialog).toHaveTextContent("下架服務：他人新增");
  });

  it.each([["直接發布", {}], ["確認變更後發布", { seoTitle: "新標題" }]])("%s時案例已不公開，說明原因並移到案例欄位，改選後不再提示", async (_name, patch) => {
    const user = setup({ draft: page({ caseId: "gone", ...patch }) });
    const message = "精選案例須是已公開的案例，請重新選擇";
    send.mockResolvedValueOnce(Response.json({ success: false, message, code: FEATURED_CASE_CODE }, { status: 400 }));
    await user.click(screen.getByRole("button", { name: "發布" }));
    const confirm = screen.queryByRole("button", { name: "確認發布" });
    if (confirm) await user.click(confirm);
    const select = screen.getByLabelText("指定案例");
    await waitFor(() => expect(select).toHaveFocus());
    expect(select).toHaveAccessibleDescription(message);
    await user.selectOptions(select, "公開案例");
    expect(select).not.toHaveAccessibleDescription();
  });
});
