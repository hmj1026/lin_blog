import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";

vi.mock("@/env.public", () => ({ publicEnv: { NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "e2e-test", NODE_ENV: "test" } }));

import { ContactForm } from "@/components/contact/contact-form";

import { readContactReceipt } from "@/lib/contact-receipt";

const types = [
  { id: "t1", slug: "project", name: "接案合作", hint: "請說明時程與預算", fieldGroup: "PROJECT" as const },
  { id: "t2", slug: "lecture", name: "講課邀約", hint: "請說明主題與人數", fieldGroup: "LECTURE" as const },
  { id: "t3", slug: "experience", name: "體驗合作", hint: null, fieldGroup: "EXPERIENCE" as const },
  { id: "t4", slug: "other", name: "其他合作", hint: null, fieldGroup: "NONE" as const },
];
const services = [{ id: "seo", name: "搜尋行銷" }, { id: "ads", name: "數位廣告" }];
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
    const html = renderToString(<ContactForm types={types} services={services} />);
    const container = document.createElement("div");
    container.innerHTML = html;

    for (const control of container.querySelectorAll("input, select, textarea, button")) expect(control).toBeDisabled();
    expect(html).not.toContain("submissionId");
    expect(html).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it("說明收集欄位、用途、處理者、保存期限與隱私連結，同意與電子報分開", () => {
    const { container } = render(<ContactForm types={types} services={services} />);

    for (const text of ["稱呼", "Email", "邀約類型", "內容", "選填欄位", "回覆", "本站管理者", "reCAPTCHA", "180 天"]) {
      expect(container).toHaveTextContent(text);
    }
    expect(screen.getByRole("link", { name: "隱私權說明" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("checkbox", { name: /我同意/ })).not.toBeChecked();
    expect(container).not.toHaveTextContent("電子報");
  });

  it.each([["lecture", "t2", "請說明主題與人數"], ["cooperation", "t1", "請說明時程與預算"]])(
    "網址參數 %s 預選類型並顯示提示", (param, id, hint) => {
      render(<ContactForm types={types} services={services} typeParam={param} />);

      expect(screen.getByLabelText("邀約類型")).toHaveValue(id);
      expect(screen.getByLabelText("邀約類型")).toHaveAccessibleDescription(hint);
    });

  it("無效參數不預選；切換類型時提示跟著換", async () => {
    const user = userEvent.setup();
    render(<ContactForm types={types} services={services} typeParam="gone" />);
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
    render(<ContactForm types={types} services={services} />);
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
    render(<ContactForm types={types} services={services} />);
    await fill(user, { captcha: false });

    await send(user);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("請完成驗證");
  });

  it("成功時朗讀後台訊息、焦點移到訊息並收起表單", async () => {
    const user = userEvent.setup();
    fetchMock.mockReturnValue(reply(201, { success: true, data: { message: "三天內回覆" } }));
    render(<ContactForm types={types} services={services} />);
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
    render(<ContactForm types={types} services={services} />);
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
    render(<ContactForm types={types} services={services} />);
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
    render(<ContactForm types={types} services={services} />);
    await fill(user);

    await send(user);

    await waitFor(() => expect(screen.getByLabelText("邀約類型")).toHaveFocus());
    expect(screen.getByLabelText("邀約類型")).toHaveAttribute("aria-invalid", "true");
  });

  it("送出成功後只留下站方訊息並開啟感謝頁", async () => {
    const user = userEvent.setup();
    const openThanks = vi.fn();
    fetchMock.mockReturnValue(reply(201, { success: true, data: { message: "已收到" } }));
    render(<ContactForm types={types} services={services} openThanks={openThanks} />);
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
    render(<ContactForm types={types} services={services} openThanks={openThanks} />);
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
    render(<ContactForm types={types} services={services} openThanks={openThanks} />);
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
    render(<ContactForm types={types} services={services} typeParam="project" openThanks={vi.fn()} />);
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
    render(<ContactForm types={types} services={services} />);
    await fill(user);

    await send(user);
    await user.click(screen.getByRole("button", { name: "送出中..." }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("依類型的選填欄位", () => {
  const typeSelect = () => screen.getByLabelText("邀約類型");
  const field = (name: string) => screen.getByLabelText(new RegExp(`^${name}`));
  const options = (name: string) => [...field(name).querySelectorAll("option")].map((option) => option.textContent);

  beforeEach(() => {
    sessionStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("選類型後才顯示該類型的欄位；都是選填", async () => {
    const user = userEvent.setup();
    render(<ContactForm types={types} services={services} />);
    expect(screen.queryByText(/選填）/)).toBeNull();

    await user.selectOptions(typeSelect(), "t1");
    expect(options("想詢問的服務")).toEqual(["請選擇", "搜尋行銷", "數位廣告", "還不確定"]);
    expect(options("每月行銷預算")).toEqual(["請選擇", "還沒決定", "3 萬元以下", "3–10 萬元", "10 萬元以上"]);
    for (const name of ["想詢問的服務", "每月行銷預算"]) expect(field(name)).not.toBeRequired();

    await user.selectOptions(typeSelect(), "t2");
    expect(screen.queryByLabelText(/^想詢問的服務/)).toBeNull();
    expect(options("講題方向")).toContain("SEO／AI 搜尋");
    expect(field("預計日期與人數")).toHaveAttribute("maxlength", "200");
    expect(field("預計日期與人數")).toHaveAccessibleDescription("例：3 月中，30 人");

    await user.selectOptions(typeSelect(), "t3");
    expect(options("體驗類型")).toEqual(["請選擇", "美食", "生活用品", "空間或活動", "其他"]);
    expect(field("希望的合作形式")).toHaveAccessibleDescription("例：體驗後寫一篇文章");

    await user.selectOptions(typeSelect(), "t4");
    expect(screen.queryByText(/選填）/)).toBeNull();
  });

  it("切換類型保留共用欄位，送出的資料不含前一種類型的欄位", async () => {
    const user = userEvent.setup();
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<ContactForm types={types} services={services} />);
    await fill(user);
    await user.selectOptions(field("每月行銷預算"), "over-100k");
    await user.selectOptions(typeSelect(), "t2");
    await user.selectOptions(field("講題方向"), "social");
    await user.type(field("預計日期與人數"), "3 月中，30 人");

    expect(screen.getByLabelText("稱呼")).toHaveValue("王小明");
    expect(screen.getByLabelText("內容")).toHaveValue("想談合作");
    await send(user);

    expect(sentBody()).toMatchObject({ typeId: "t2" });
    expect(sentBody().details).toEqual({ topic: "social", schedule: "3 月中，30 人" });
  });

  it("從服務項目頁開啟時選好接案類型與該服務", () => {
    render(<ContactForm types={types} services={services} serviceParam="ads" />);

    expect(typeSelect()).toHaveValue("t1");
    expect(field("想詢問的服務")).toHaveValue("ads");
    expect(screen.queryByText(/目前未提供/)).toBeNull();
  });

  it.each([["仍有其他服務", services], ["服務項目頁未公開", []]])("服務已下架（%s）時改為還不確定並說明，改選後提示消失", async (_label, open) => {
    const user = userEvent.setup();
    render(<ContactForm types={types} services={open} serviceParam="gone" />);

    expect(field("想詢問的服務")).toHaveDisplayValue("還不確定");
    expect(field("想詢問的服務")).toHaveAccessibleDescription(/目前未提供/);
    await user.selectOptions(field("想詢問的服務"), "");
    expect(screen.queryByText(/目前未提供/)).toBeNull();
  });

  it("沒有上架的服務時不顯示服務欄位，仍可填預算", () => {
    render(<ContactForm types={types} services={[]} typeParam="project" />);

    expect(screen.queryByLabelText(/^想詢問的服務/)).toBeNull();
    expect(field("每月行銷預算")).toBeVisible();
  });

  it("送出時服務已下架：移到服務欄位並移除該選項，其他內容保留，改選後以新識別碼送出", async () => {
    const user = userEvent.setup();
    const message = "所選服務目前未提供，請重新選擇";
    fetchMock.mockReturnValueOnce(reply(409, { success: false, message, code: "service" }));
    render(<ContactForm types={types} services={services} serviceParam="seo" />);
    await fill(user);
    await user.selectOptions(field("每月行銷預算"), "under-30k");
    await send(user);

    await waitFor(() => expect(field("想詢問的服務")).toHaveFocus());
    expect(field("想詢問的服務")).toHaveAccessibleDescription(message);
    expect(options("想詢問的服務")).toEqual(["請選擇", "數位廣告", "還不確定"]);
    expect(field("想詢問的服務")).toHaveValue("");
    expect(field("每月行銷預算")).toHaveValue("under-30k");
    expect(screen.getByLabelText("內容")).toHaveValue("想談合作");

    fetchMock.mockReturnValue(new Promise(() => {}));
    await user.selectOptions(field("想詢問的服務"), "ads");
    await user.click(screen.getByTestId("recaptcha-stub-token-e2e-pass"));
    await send(user);
    expect(sentBody(1).details).toEqual({ service: "ads", budget: "under-30k" });
    expect(sentBody(1).submissionId).not.toBe(sentBody(0).submissionId);
  });

  it("伺服器指出選填欄位有誤時標示該欄位並保留內容", async () => {
    const user = userEvent.setup();
    fetchMock.mockReturnValue(reply(400, { success: false, message: "每月行銷預算的選項不正確，請重新選擇", code: "budget" }));
    render(<ContactForm types={types} services={services} />);
    await fill(user);
    await user.selectOptions(field("每月行銷預算"), "undecided");
    await send(user);

    await waitFor(() => expect(field("每月行銷預算")).toHaveFocus());
    expect(field("每月行銷預算")).toHaveAttribute("aria-invalid", "true");
    expect(field("每月行銷預算")).toHaveValue("undecided");
  });

  it("修改選填欄位後重試使用新的識別碼", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(() => Promise.reject(new Error("offline")));
    render(<ContactForm types={types} services={services} />);
    await fill(user);
    await send(user);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("暫時無法送出"));
    await user.selectOptions(field("每月行銷預算"), "undecided");
    await user.click(screen.getByTestId("recaptcha-stub-token-e2e-pass"));
    await send(user);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(sentBody(1).submissionId).not.toBe(sentBody(0).submissionId);
  });
});
