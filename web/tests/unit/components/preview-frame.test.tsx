import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PreviewFrame } from "@/components/preview-frame";
import { readPreviewSelection } from "@/lib/preview-selection";

const outer = { postMessage: vi.fn() };
const parent = Object.getOwnPropertyDescriptor(window, "parent")!;

beforeEach(() => {
  outer.postMessage.mockReset();
  Object.defineProperty(window, "parent", { configurable: true, value: outer });
});
afterEach(() => Object.defineProperty(window, "parent", parent));

function show(selectable = true) {
  render(
    <PreviewFrame layout="EDITORIAL" selectable={selectable}>
      <header><a href="/blog">文章</a><button type="button">切換主題</button></header>
      <section data-home-section="latest"><a href="/blog/a">第一篇</a></section>
      <p>其他文字</p>
      <footer>頁尾文字</footer>
    </PreviewFrame>,
  );
}

describe("草稿預覽的點選", () => {
  it.each([["第一篇", "latest"], ["文章", "header"], ["頁尾文字", "footer"]])("點「%s」通知編輯畫面，連結不開啟", (text, target) => {
    show();
    const opened = fireEvent.click(screen.getByText(text));
    expect(outer.postMessage).toHaveBeenCalledWith({ type: "homepage-preview:select", target }, window.location.origin);
    if (screen.getByText(text).closest("a")) expect(opened).toBe(false);
  });

  it("按鈕與區塊以外的位置不算點選", () => {
    show();
    outer.postMessage.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "切換主題" }));
    fireEvent.click(screen.getByText("其他文字"));
    expect(outer.postMessage).not.toHaveBeenCalled();
  });

  it("沒有可點選編輯的頁面只攔下連結", () => {
    show(false);
    outer.postMessage.mockClear();
    expect(fireEvent.click(screen.getByText("第一篇"))).toBe(false);
    expect(outer.postMessage).not.toHaveBeenCalled();
  });
});

describe("看位置", () => {
  const scrollTo = vi.fn();
  beforeEach(() => vi.stubGlobal("scrollTo", scrollTo));
  afterEach(() => {
    vi.unstubAllGlobals();
    scrollTo.mockReset();
  });

  function open() {
    render(<PreviewFrame layout="EDITORIAL"><div data-placement="life">圖</div></PreviewFrame>);
    expect(outer.postMessage).toHaveBeenCalledWith({ type: "homepage-preview:ready" }, window.location.origin);
    outer.postMessage.mockClear();
  }
  const fromEditor = { source: outer as never };

  it.each([["life", true], ["cta", false]])("捲到 %s 並回報是否找到", (placement, found) => {
    open();
    const event = new MessageEvent("message", { data: { type: "homepage-preview:locate", placement }, origin: window.location.origin });
    Object.defineProperty(event, "source", { value: fromEditor.source });
    window.dispatchEvent(event);
    expect(outer.postMessage).toHaveBeenCalledWith({ type: "homepage-preview:located", placement, found }, window.location.origin);
    expect(scrollTo).toHaveBeenCalledTimes(found ? 1 : 0);
  });

  it.each([
    ["其他來源", "life", { origin: "https://evil.example" }],
    ["不認得的位置", '"],body', {}],
    ["其他視窗", "life", { source: null }],
  ])("忽略%s的要求", (_name, placement, patch) => {
    open();
    const event = new MessageEvent("message", { data: { type: "homepage-preview:locate", placement }, origin: window.location.origin, ...patch });
    if (!("source" in patch)) Object.defineProperty(event, "source", { value: fromEditor.source });
    window.dispatchEvent(event);
    expect(outer.postMessage).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe("編輯畫面接收點選", () => {
  const preview = {} as Window;
  const event = (patch: object = {}) =>
    ({ source: preview, origin: window.location.origin, data: { type: "homepage-preview:select", target: "hero" }, ...patch }) as MessageEvent;

  it("接受預覽視窗送出的已知區塊", () => {
    expect(readPreviewSelection(event(), preview)).toBe("hero");
  });

  it.each([
    ["其他視窗", { source: {} }],
    ["其他來源", { origin: "https://evil.example" }],
    ["未知的區塊", { data: { type: "homepage-preview:select", target: '"],body' } }],
    ["繼承的屬性名稱", { data: { type: "homepage-preview:select", target: "toString" } }],
    ["其他訊息", { data: "hero" }],
    ["空訊息", { data: null }],
  ])("忽略%s", (_name, patch) => {
    expect(readPreviewSelection(event(patch), preview)).toBeNull();
  });
});
