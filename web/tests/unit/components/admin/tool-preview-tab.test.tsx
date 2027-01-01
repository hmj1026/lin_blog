import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDeferredPreview } from "@/components/admin/tool-editor/use-deferred-preview";
import type { Draft } from "@/components/admin/use-draft";

const draft = (state: Partial<Draft>) => ({
  dirty: true, busy: "save", failure: null, conflict: null, unavailable: null, save: vi.fn(), ...state,
}) as unknown as Draft;
const fakeTab = () => ({ closed: false, location: { href: "" }, opener: {}, close: vi.fn(), focus: vi.fn(), document: { body: { textContent: "" } } });
const setup = (state: Partial<Draft> = {}) => {
  const tabs = [fakeTab(), fakeTab()];
  const open = vi.spyOn(window, "open");
  for (const tab of tabs) open.mockReturnValueOnce(tab as unknown as Window);
  const onError = vi.fn();
  const view = renderHook(({ value }) => useDeferredPreview(value, "/preview", onError), { initialProps: { value: draft(state) } });
  return { tabs, open, onError, view };
};
const saved = () => draft({ dirty: false, busy: null });

describe("儲存中的預覽分頁", () => {
  afterEach(() => vi.restoreAllMocks());

  it("連按預覽重用同一個分頁", () => {
    const { tabs, open, view } = setup();
    act(() => view.result.current());
    act(() => view.result.current());
    expect(open).toHaveBeenCalledTimes(1);
    expect(tabs[0].focus).toHaveBeenCalled();
    view.rerender({ value: saved() });
    expect(tabs[0].location.href).toBe("/preview");
  });
  it("等待中的分頁已被關掉時另開一個", () => {
    const { tabs, open, view } = setup();
    act(() => view.result.current());
    tabs[0].closed = true;
    act(() => view.result.current());
    expect(open).toHaveBeenCalledTimes(2);
    view.rerender({ value: saved() });
    expect([tabs[0].location.href, tabs[1].location.href]).toEqual(["", "/preview"]);
  });
  it("分頁被關掉後不再操作它", () => {
    const { tabs, onError, view } = setup();
    act(() => view.result.current());
    tabs[0].closed = true;
    view.rerender({ value: draft({ busy: null, failure: "失敗" }) });
    expect(tabs[0].document.body.textContent).toBe("正在儲存，完成後開啟預覽…");
    expect(onError).not.toHaveBeenCalled();
  });
  it("離開編輯頁時關閉等待中的分頁，已開啟的預覽不動", () => {
    const waiting = setup();
    act(() => waiting.view.result.current());
    waiting.view.unmount();
    expect(waiting.tabs[0].close).toHaveBeenCalled();
    vi.restoreAllMocks();

    const opened = setup({ dirty: false, busy: null });
    act(() => opened.view.result.current());
    opened.view.unmount();
    expect(opened.tabs[0].close).not.toHaveBeenCalled();
  });
});
