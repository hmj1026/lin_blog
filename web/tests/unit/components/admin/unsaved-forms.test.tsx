import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CategoryAdminClient } from "@/components/admin/category-admin-client";
import { RoleAdminClient } from "@/components/admin/role-admin-client";
import { TagAdminClient } from "@/components/admin/tag-admin-client";
import { UserAdminClient } from "@/components/admin/user-admin-client";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
const ok = (data: unknown) => ({ ok: true, json: async () => ({ success: true, data }) });

/** 是否會在離開分頁時提醒；代表表單仍有未儲存內容。 */
function hasUnsaved() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

const category = { purpose: "PROFESSIONAL" as const, id: "1", slug: "tech", name: "科技", showInNav: true, navOrder: 1, postCount: 0, deletedAt: null };
const tag = { id: "1", slug: "seo", name: "搜尋", postCount: 0, deletedAt: null };
const role = { id: "r1", key: "EDITOR", name: "編輯者", permissionKeys: ["admin:access"], activeUserCount: 0 };
const permissions = [{ key: "admin:access", name: "後台存取" }];
const users = ["a", "b"].map((id) => ({ id, email: `${id}@example.com`, name: id, roleId: "r1", roleKey: "EDITOR", roleName: "編輯者", deletedAt: null }));

beforeEach(() => fetchMock.mockReset());

describe.each([
  ["分類", () => <CategoryAdminClient initialCategories={[category]} />, "科技 名稱", "科技"],
  ["標籤", () => <TagAdminClient initialTags={[tag]} />, "搜尋 名稱", "搜尋"],
])("%s列表編輯", (_, element, label, name) => {
  it("修改後可取消，確認前保留輸入", async () => {
    render(element());
    expect(hasUnsaved()).toBe(false);
    const input = screen.getByLabelText(label);
    await userEvent.type(input, "改");
    expect(hasUnsaved()).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: `取消編輯 ${name}` }));
    expect(screen.getByDisplayValue(`${name}改`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "放棄變更" }));
    expect(screen.getByDisplayValue(name)).toBeInTheDocument();
    expect(hasUnsaved()).toBe(false);
  });

  it("儲存成功後不再提醒，失敗時以錯誤訊息呈現並保留輸入", async () => {
    render(element());
    await userEvent.type(screen.getByLabelText(label), "改");
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ success: false, message: "代稱重複" }) });
    await userEvent.click(screen.getByRole("button", { name: "儲存" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("代稱重複");
    expect(hasUnsaved()).toBe(true);

    fetchMock.mockResolvedValueOnce(ok({}));
    await userEvent.click(screen.getByRole("button", { name: "儲存" }));
    expect(await screen.findByRole("status")).toHaveTextContent("已更新");
    expect(hasUnsaved()).toBe(false);
  });
});

it("角色取消編輯後還原名稱與權限", async () => {
  render(<RoleAdminClient permissions={permissions} initialRoles={[role]} />);
  const card = screen.getByRole("group", { name: "角色 編輯者" });
  await userEvent.click(within(card).getByRole("checkbox", { name: /後台存取/ }));
  await userEvent.click(within(card).getByRole("button", { name: "取消編輯 編輯者" }));
  await userEvent.click(screen.getByRole("button", { name: "放棄變更" }));
  expect(within(card).getByRole("checkbox", { name: /後台存取/ })).toBeChecked();
  expect(hasUnsaved()).toBe(false);
});

it("使用者有未儲存內容時，切換到別人前先詢問", async () => {
  render(<UserAdminClient initialUsers={users} roles={[{ id: "r1", key: "EDITOR", name: "編輯者" }]} />);
  await userEvent.click(screen.getByRole("button", { name: "編輯使用者 a@example.com" }));
  await userEvent.type(screen.getByLabelText("使用者名稱"), "改");
  await userEvent.click(screen.getByRole("button", { name: "編輯使用者 b@example.com" }));
  expect(screen.getByLabelText("使用者名稱")).toHaveValue("a改");
  await userEvent.click(screen.getByRole("button", { name: "放棄變更" }));
  expect(screen.getByLabelText("使用者 Email")).toHaveValue("b@example.com");

  await userEvent.click(screen.getByRole("button", { name: "關閉編輯" }));
  expect(screen.queryByLabelText("使用者 Email")).not.toBeInTheDocument();
});
