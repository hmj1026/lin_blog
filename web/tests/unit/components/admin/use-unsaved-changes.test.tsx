import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

function Form({ dirty }: { dirty: boolean }) {
  const { dialog } = useUnsavedChanges(dirty);
  return (
    <>
      <input aria-label="名稱" defaultValue="已輸入" />
      <a href="/admin/tags">標籤</a>
      <a href="/admin/tags" target="_blank" rel="noreferrer">新分頁</a>
      {dialog}
    </>
  );
}

function unloadBlocked() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => push.mockClear());

describe("useUnsavedChanges", () => {
  it("有未儲存內容時，站內連結先詢問；選擇留下保留輸入", async () => {
    render(<Form dirty />);
    await userEvent.click(screen.getByRole("link", { name: "標籤" }));
    expect(screen.getByRole("dialog", { name: "尚有未儲存變更" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("名稱")).toHaveValue("已輸入");
    expect(push).not.toHaveBeenCalled();
  });

  it("確認後才離開", async () => {
    render(<Form dirty />);
    await userEvent.click(screen.getByRole("link", { name: "標籤" }));
    await userEvent.click(screen.getByRole("button", { name: "仍要離開" }));
    expect(push).toHaveBeenCalledWith("/admin/tags");
  });

  it("關閉或重新整理分頁時由瀏覽器提醒，儲存後不再提醒", () => {
    const { rerender } = render(<Form dirty />);
    expect(unloadBlocked()).toBe(true);
    rerender(<Form dirty={false} />);
    expect(unloadBlocked()).toBe(false);
  });

  it("沒有變更或另開分頁時不攔截", () => {
    const { rerender } = render(<Form dirty={false} />);
    fireEvent.click(screen.getByRole("link", { name: "標籤" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    rerender(<Form dirty />);
    fireEvent.click(screen.getByRole("link", { name: "新分頁" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
