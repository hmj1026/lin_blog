import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { InquiryTypeList } from "@/components/admin/inquiry-type-list";

const items = [
  { id: "t1", name: "接案合作", slug: "project", hint: "說明", fieldGroup: "PROJECT", enabled: true, deletedAt: null },
  { id: "t2", name: "講課邀約", slug: "lecture", hint: null, fieldGroup: "LECTURE", enabled: false, deletedAt: null },
];
const fetchMock = vi.fn();
const ok = (data: unknown = {}) => new Response(JSON.stringify({ success: true, data }));
const sent = (call = 0) => [fetchMock.mock.calls[call][0], fetchMock.mock.calls[call][1].method, JSON.parse(fetchMock.mock.calls[call][1].body ?? "null")];
const row = (name: string) => screen.getByRole("group", { name });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => ok());
});

describe("邀約類型清單", () => {
  it("新增類型", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => ok({ id: "t3", name: "顧問", slug: "consulting", hint: null, fieldGroup: "EXPERIENCE", enabled: true, deletedAt: null }));
    render(<InquiryTypeList items={items} />);
    const form = screen.getByRole("group", { name: "新增邀約類型" });
    await user.type(within(form).getByLabelText("名稱"), "顧問");
    await user.type(within(form).getByLabelText("網址參數"), "consulting");
    const group = within(form).getByLabelText("表單欄位");
    expect(within(group).getAllByRole("option").map((option) => option.textContent)).toEqual(["無", "接案", "講課", "體驗"]);
    expect(group).toHaveValue("NONE");
    await user.selectOptions(group, "體驗");

    await user.click(within(form).getByRole("button", { name: "新增" }));

    expect(within(form).getByLabelText("表單欄位")).toHaveValue("NONE");
    expect(sent()).toEqual(["/api/admin/inquiry-types", "POST", { name: "顧問", slug: "consulting", hint: "", fieldGroup: "EXPERIENCE", enabled: true }]);
    expect(await screen.findByRole("group", { name: "顧問" })).toBeVisible();
    expect(within(form).getByLabelText("名稱")).toHaveValue("");
  });

  it("欄位有誤時在該欄位說明，不送出", async () => {
    const user = userEvent.setup();
    render(<InquiryTypeList items={items} />);
    const form = screen.getByRole("group", { name: "新增邀約類型" });
    await user.type(within(form).getByLabelText("名稱"), "顧問");
    await user.type(within(form).getByLabelText("網址參數"), "cooperation");

    await user.click(within(form).getByRole("button", { name: "新增" }));

    expect(within(form).getByLabelText("網址參數")).toHaveAccessibleDescription(expect.stringContaining("保留給舊網址"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("改名與停用後儲存；取消可還原未儲存內容", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => ok({ ...items[0], name: "新名稱", enabled: false }));
    render(<InquiryTypeList items={items} />);
    await user.clear(within(row("接案合作")).getByLabelText("名稱"));
    await user.type(within(row("接案合作")).getByLabelText("名稱"), "新名稱");
    await user.click(within(row("接案合作")).getByLabelText("啟用"));

    await user.click(within(row("接案合作")).getByRole("button", { name: "儲存" }));

    expect(sent()).toEqual(["/api/admin/inquiry-types/t1", "PUT", { name: "新名稱", slug: "project", hint: "說明", fieldGroup: "PROJECT", enabled: false }]);
    await waitFor(() => expect(screen.getByRole("group", { name: "新名稱" })).toBeVisible());

    await user.type(within(row("講課邀約")).getByLabelText("名稱"), "X");
    await user.click(within(row("講課邀約")).getByRole("button", { name: "取消" }));
    await user.click(screen.getByRole("button", { name: "放棄變更" }));
    expect(within(row("講課邀約")).getByLabelText("名稱")).toHaveValue("講課邀約");
  });

  it("上移送出完整順序", async () => {
    const user = userEvent.setup();
    render(<InquiryTypeList items={items} />);

    await user.click(within(row("講課邀約")).getByRole("button", { name: "上移" }));

    expect(sent()).toEqual(["/api/admin/inquiry-types", "PUT", { ids: ["t2", "t1"] }]);
    await waitFor(() => expect(screen.getAllByRole("group").map((group) => group.getAttribute("aria-label")).filter(Boolean))
      .toEqual(["新增邀約類型", "講課邀約", "接案合作"]));
  });

  it("確認後刪除，可從已刪除清單還原", async () => {
    const user = userEvent.setup();
    render(<InquiryTypeList items={items} />);

    await user.click(within(row("接案合作")).getByRole("button", { name: "刪除" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("送出時的名稱");
    await user.click(screen.getByRole("button", { name: "確認刪除" }));
    await waitFor(() => expect(screen.queryByRole("group", { name: "接案合作" })).toBeNull());
    await user.click(screen.getByRole("button", { name: "已刪除" }));
    await user.click(screen.getByRole("button", { name: "還原 接案合作" }));

    expect(sent(1)).toEqual(["/api/admin/inquiry-types/t1", "PATCH", { restore: true }]);
    await user.click(screen.getByRole("button", { name: "返回清單" }));
    expect(row("接案合作")).toBeVisible();
  });

  it("載入時已刪除的類型還原後，編輯再取消仍是還原狀態", async () => {
    const user = userEvent.setup();
    render(<InquiryTypeList items={[items[0], { ...items[1], deletedAt: "2026-12-24T00:00:00.000Z" }]} />);
    await user.click(screen.getByRole("button", { name: "已刪除" }));
    await user.click(screen.getByRole("button", { name: "還原 講課邀約" }));
    await user.click(screen.getByRole("button", { name: "返回清單" }));
    await user.type(within(row("講課邀約")).getByLabelText("名稱"), "X");

    await user.click(within(row("講課邀約")).getByRole("button", { name: "取消" }));
    await user.click(screen.getByRole("button", { name: "放棄變更" }));

    expect(within(row("講課邀約")).getByLabelText("名稱")).toHaveValue("講課邀約");
  });

  it("失敗時顯示原因並保留輸入", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ success: false, message: "網址參數已被使用" }), { status: 409 }));
    render(<InquiryTypeList items={items} />);
    await user.type(within(row("接案合作")).getByLabelText("名稱"), "改");

    await user.click(within(row("接案合作")).getByRole("button", { name: "儲存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("網址參數已被使用");
    expect(within(row("接案合作")).getByLabelText("名稱")).toHaveValue("接案合作改");
  });
});
