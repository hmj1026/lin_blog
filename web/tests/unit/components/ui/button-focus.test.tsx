import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button } from "@/components/ui/button";

const view = (disabled: boolean) => <><Button disabled={disabled}>儲存</Button><input aria-label="名稱" /></>;
const save = () => screen.getByRole("button", { name: "儲存" });

/** jsdom 停用按鈕時不會移走焦點，以 blur 重現瀏覽器的行為。 */
function disableWhileFocused(rerender: (ui: React.ReactElement) => void) {
  save().focus();
  rerender(view(true));
  save().blur();
  expect(document.body).toHaveFocus();
}

describe("按鈕停用期間的焦點", () => {
  it("恢復可用後交還焦點", () => {
    const { rerender } = render(view(false));
    disableWhileFocused(rerender);
    rerender(view(false));
    expect(save()).toHaveFocus();
  });

  it("使用者已移到其他欄位時不搶焦點", () => {
    const { rerender } = render(view(false));
    disableWhileFocused(rerender);
    screen.getByLabelText("名稱").focus();
    rerender(view(false));
    expect(screen.getByLabelText("名稱")).toHaveFocus();
  });

  it("原本沒有焦點的按鈕不會取得焦點", () => {
    const { rerender } = render(view(false));
    rerender(view(true));
    rerender(view(false));
    expect(document.body).toHaveFocus();
  });
});
