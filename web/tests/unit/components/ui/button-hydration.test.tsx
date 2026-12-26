import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Button, PlainButton } from "@/components/ui/button";

/** 按鍵或點擊落在 hydration 之前會沒有人處理；元件自己停用，呼叫端不需記得。 */
describe.each([["Button", Button], ["PlainButton", PlainButton]])("%s 的 hydration 閘門", (_name, Component) => {
  it("伺服器輸出為停用，React 接手後可點擊", async () => {
    const onClick = vi.fn();
    const view = <Component onClick={onClick}>儲存</Component>;
    const container = document.createElement("div");
    document.body.append(container);
    container.innerHTML = renderToString(view);
    const button = container.querySelector("button")!;
    expect(button).toBeDisabled();

    const root = await act(async () => hydrateRoot(container, view));
    expect(button).toBeEnabled();
    button.click();
    expect(onClick).toHaveBeenCalledOnce();

    await act(async () => root.unmount());
    container.remove();
  });

  it("呼叫端停用時，hydration 後仍維持停用", async () => {
    const view = <Component disabled>儲存</Component>;
    const container = document.createElement("div");
    container.innerHTML = renderToString(view);
    const root = await act(async () => hydrateRoot(container, view));
    expect(container.querySelector("button")).toBeDisabled();
    await act(async () => root.unmount());
  });
});
