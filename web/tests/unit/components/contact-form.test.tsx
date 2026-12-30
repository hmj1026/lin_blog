import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";

vi.mock("@/env.public", () => ({ publicEnv: { NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "e2e-test", NODE_ENV: "test" } }));

import { ContactForm } from "@/components/contact/contact-form";

import { readContactReceipt } from "@/lib/contact-receipt";

const types = [
  { id: "t1", slug: "project", name: "接案合作", hint: "請說明時程與預算" },
  { id: "t2", slug: "lecture", name: "講課邀約", hint: "請說明主題與人數" },
];
const fetchMock = vi.fn();
const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));

async function fill(user: ReturnType<typeof userEvent.setup>, options: { captcha?: boolean } = {}) {
  await user.type(screen.getByLabelText("稱呼"), "王小明");
  await user.type(screen.getByLabelText("Email"), "visitor@example.test");
  await user.selectOptions(screen.getByLabelText("邀約類型"), "t1");
  await user.type(screen.getByLabelText("內容"), "想談合作");
  await user.click(screen.getByRole("checkbox", { name: /我同意/ }));
  if (options.captcha !== false) await user.click(screen.getByTestId("recaptcha-stub-token-e2e-pass"));
}
const send = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("button", { name: "送出" }));
const sentBody = (call = 0) => JSON.parse(fetchMock.mock.calls[call][1].body);

describe("ContactForm", () => {
  beforeEach(() => {
    sessionStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("hydration 完成前停用欄位與送出；伺服器輸出不含送出識別碼", () => {
    const html = renderToString(<ContactForm types={types} />);
    const container = document.createElement("div");
    container.innerHTML = html;

    for (const control of container.querySelectorAll("input, select, textarea, button")) expect(control).toBeDisabled();
    expect(html).not.toContain("submissionId");
    expect(html).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it("說明收集欄位、用途、處理者、保存期限與隱私連結，同意與電子報分開", () => {
    const { container } = render(<ContactForm types={types} />);

    for (const text of ["稱呼", "Email", "邀約類型", "內容", "回覆", "本站管理者", "reCAPTCHA", "180 天"]) {
      expect(container).toHaveTextContent(text);
    }
    expect(screen.getByRole("link", { name: "隱私權說明" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("checkbox", { name: /我同意/ })).not.toBeChecked();
    expect(container).not.toHaveTextContent("電子報");
  });

  it.each([["lecture", "t2", "請說明主題與人數"], ["cooperation", "t1", "請說明時程與預算"]])(
    "網址參數 %s 預選類型並顯示提示", (param, id, hint) => {
      render(<ContactForm types={types} typeParam={param} />);

      expect(screen.getByLabelText("邀約類型")).toHaveValue(id);
      expect(screen.getByLabelText("邀約類型")).toHaveAccessibleDescription(hint);
    });

  it("無效參數不預選；切換類型時提示跟著換", async () => {
    const user = userEvent.setup();
    render(<ContactForm types={types} typeParam="gone" />);
    const select = screen.getByLabelText("邀約類型");
    expect(select).toHaveValue("");
    expect(screen.queryByText("請說明時程與預算")).toBeNull();

    await user.selectOptions(select, "t2");
    expect(screen.getByText("請說明主題與人數")).toBeVisible();
    await user.selectOptions(select, "t1");
    expect(screen.queryByText("請說明主題與人數")).toBeNull();
    expect(screen.getByText("請說明時程與預算")).toBeVisible();
  });

  it("欄位有誤時不送出，逐欄說明、焦點移到第一個錯誤欄位並保留輸入", async () => {
    const user = userEvent.setup();
    render(<ContactForm types={types} />);
    await user.type(screen.getByLabelText("稱呼"), "王小明");
    await user.type(screen.getByLabelText("Email"), "bad");

    await send(user);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Email")).toHaveFocus();
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("Email 格式不正確");
    expect(screen.getByLabelText("內容")).toHaveAccessibleDescription("請填寫內容");
    expect(screen.getByRole("status")).toHaveTextContent("請確認標示的欄位");
    expect(screen.getByLabelText("稱呼")).toHaveValue("王小明");
  });

  it("未完成人機驗證時提示", async () => {
    const user = userEvent.setup();
    render(<ContactForm types={types} />);
    await fill(user, { captcha: false });

    await send(user);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("請完成驗證");
  });

  it("成功時朗讀後台訊息、焦點移到訊息並收起表單", async () => {
    const user = userEvent.setup();
    fetchMock.mockReturnValue(reply(201, { success: true, data: { message: "三天內回覆" } }));
    render(<ContactForm types={types} />);
    await fill(user);

    await send(user);

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("三天內回覆"));
    expect(screen.getByRole("status")).toHaveFocus();
    expect(screen.queryByLabelText("稱呼")).toBeNull();
    expect(sentBody()).toMatchObject({
      name: "王小明", email: "visitor@example.test", typeId: "t1", message: "想談合作", consent: true,
      captchaToken: "e2e-pass", submissionId: expect.stringMatching(/^[A-Za-z0-9-]{16,64}$/),
    });
  });

  it.each([
    ["伺服器錯誤", () => reply(500, { success: false, message: "系統無法保存，請稍後再試" }), "系統無法保存"],
    ["限流", () => reply(429, { success: false, message: "送出過於頻繁，請稍後再試" }), "稍後再試"],
    ["網路錯誤", () => Promise.reject(new Error("offline")), "暫時無法送出"],
    ["非預期回應", () => Promise.resolve(new Response("<html>", { status: 200 })), "暫時無法送出"],
  ])("%s 時保留內容、不顯示成功，重試沿用同一識別碼", async (_label, response, message) => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(response);
    render(<ContactForm types={types} />);
    await fill(user);

    await send(user);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(message));
    expect(screen.getByLabelText("內容")).toHaveValue("想談合作");
    expect(screen.getByLabelText("稱呼")).toHaveValue("王小明");
    await user.click(screen.getByTestId("recaptcha-stub-token-e2e-pass"));
    await send(user);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(sentBody(1).submissionId).toBe(sentBody(0).submissionId);
  });

  it.each([
    ["稱呼", async (user: ReturnType<typeof userEvent.setup>) => user.type(screen.getByLabelText("稱呼"), "改")],
    ["Email", async (user: ReturnType<typeof userEvent.setup>) => user.type(screen.getByLabelText("Email"), "m")],
    ["邀約類型", async (user: ReturnType<typeof userEvent.setup>) => user.selectOptions(screen.getByLabelText("邀約類型"), "t2")],
    ["內容", async (user: ReturnType<typeof userEvent.setup>) => user.type(screen.getByLabelText("內容"), "補充")],
  ])("送出失敗後修改%s即更換識別碼", async (_label, edit) => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(() => Promise.reject(new Error("offline")));
    render(<ContactForm types={types} />);
    await fill(user);
    await send(user);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("暫時無法送出"));

    await edit(user);
    await user.click(screen.getByTestId("recaptcha-stub-token-e2e-pass"));
    await send(user);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(sentBody(1).submissionId).not.toBe(sentBody(0).submissionId);
  });

  it("類型已停用時標示在類型欄位並移動焦點", async () => {
    const user = userEvent.setup();
    fetchMock.mockReturnValue(reply(409, { success: false, message: "所選邀約類型已停用，請重新選擇" }));
    render(<ContactForm types={types} />);
    await fill(user);

    await send(user);

    await waitFor(() => expect(screen.getByLabelText("邀約類型")).toHaveFocus());
    expect(screen.getByLabelText("邀約類型")).toHaveAttribute("aria-invalid", "true");
  });

  it("送出成功後只留下站方訊息並開啟感謝頁", async () => {
    const user = userEvent.setup();
    const openThanks = vi.fn();
    fetchMock.mockReturnValue(reply(201, { success: true, data: { message: "已收到" } }));
    render(<ContactForm types={types} openThanks={openThanks} />);
    await fill(user);
    await send(user);

    await waitFor(() => expect(openThanks).toHaveBeenCalledOnce());
    expect(readContactReceipt()).toBe("已收到");
    expect(sessionStorage.getItem("lin-blog:reader-actions")).toBe("contact_submitted");
    expect(JSON.stringify({ ...sessionStorage })).not.toMatch(/王小明|visitor@|想談合作/);
    expect(screen.queryByLabelText("稱呼")).not.toBeInTheDocument();
  });

  it("送出失敗時不開啟感謝頁", async () => {
    const user = userEvent.setup();
    const openThanks = vi.fn();
    fetchMock.mockReturnValue(reply(500, { success: false, message: "系統無法保存" }));
    render(<ContactForm types={types} openThanks={openThanks} />);
    await fill(user);
    await send(user);

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("系統無法保存"));
    expect(openThanks).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });

  it("瀏覽器停用儲存空間時停在表單頁顯示成功訊息", async () => {
    const user = userEvent.setup();
    const openThanks = vi.fn();
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("denied", "SecurityError"); });
    fetchMock.mockReturnValue(reply(201, { success: true, data: { message: "已收到" } }));
    render(<ContactForm types={types} openThanks={openThanks} />);
    await fill(user);
    await send(user);

    await waitFor(() => expect(screen.getByRole("status")).toHaveFocus());
    setItem.mockRestore();
    expect(screen.getByRole("status")).toHaveTextContent("已收到");
    expect(openThanks).not.toHaveBeenCalled();
  });

  it("只用鍵盤即可填寫並送出", async () => {
    const user = userEvent.setup();
    fetchMock.mockReturnValue(reply(201, { success: true, data: { message: "已收到" } }));
    render(<ContactForm types={types} typeParam="project" openThanks={vi.fn()} />);
    const tabTo = async (element: HTMLElement) => {
      for (let step = 0; step < 20 && document.activeElement !== element; step++) await user.tab();
      expect(element).toHaveFocus();
    };

    await tabTo(screen.getByLabelText("稱呼"));
    await user.keyboard("王小明");
    await tabTo(screen.getByLabelText("Email"));
    await user.keyboard("visitor@example.test");
    await tabTo(screen.getByLabelText("內容"));
    await user.keyboard("想談合作");
    await tabTo(screen.getByRole("checkbox", { name: /我同意/ }));
    await user.keyboard(" ");
    await tabTo(screen.getByTestId("recaptcha-stub-token-e2e-pass"));
    await user.keyboard("{Enter}");
    await tabTo(screen.getByRole("button", { name: "送出" }));
    await user.keyboard("{Enter}");

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("已收到"));
  });

  it("送出中重複點擊只送出一次", async () => {
    const user = userEvent.setup();
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<ContactForm types={types} />);
    await fill(user);

    await send(user);
    await user.click(screen.getByRole("button", { name: "送出中..." }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
