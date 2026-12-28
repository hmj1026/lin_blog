import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DraftWorkspace } from "@/components/admin/draft-workspace";

const setup = () => {
  render(<DraftWorkspace preview={<iframe title="草稿預覽" />}><input aria-label="標題" /></DraftWorkspace>);
  return userEvent.setup();
};
const pane = (element: HTMLElement) => element.parentElement!;

beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

describe("編輯與預覽版面", () => {
  it("窄畫面預設顯示編輯，切換後改顯示預覽，已輸入的內容保留", async () => {
    const user = setup();
    await user.type(screen.getByLabelText("標題"), "新標題");
    expect(screen.getByRole("button", { name: "編輯" })).toHaveAttribute("aria-pressed", "true");
    expect(pane(screen.getByTitle("草稿預覽"))).toHaveClass("max-lg:invisible");
    expect(pane(screen.getByLabelText("標題"))).not.toHaveClass("max-lg:hidden");

    await user.click(screen.getByRole("button", { name: "預覽" }));
    expect(screen.getByRole("button", { name: "預覽" })).toHaveAttribute("aria-pressed", "true");
    expect(pane(screen.getByTitle("草稿預覽"))).not.toHaveClass("max-lg:invisible");
    expect(pane(screen.getByLabelText("標題"))).toHaveClass("max-lg:hidden");
    expect(screen.getByLabelText("標題")).toHaveValue("新標題");
  });

  it("從預覽切回編輯時回到原本的位置", async () => {
    const user = setup();
    vi.stubGlobal("scrollY", 1800);
    await user.click(screen.getByRole("button", { name: "預覽" }));
    vi.stubGlobal("scrollY", 100);
    await user.click(screen.getByRole("button", { name: "編輯" }));
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 1800);
  });
});
