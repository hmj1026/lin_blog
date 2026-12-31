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

describe("看位置的標示", () => {
  const scrollTo = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("scrollTo", scrollTo);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    scrollTo.mockReset();
  });

  const rect = (top: number, height: number) => ({ top, height }) as DOMRect;
  function open() {
    const view = render(
      <PreviewFrame layout="V9">
        <header className="v9-header">頁首</header>
        <span data-placement="life">生活</span>
        <span data-placement="cta">合作</span>
      </PreviewFrame>,
    );
    const at = (selector: string) => view.container.querySelector<HTMLElement>(selector)!;
    vi.spyOn(at(".v9-header"), "getBoundingClientRect").mockReturnValue(rect(0, 80));
    vi.spyOn(at("[data-placement='life']"), "getBoundingClientRect").mockReturnValue(rect(500, 200));
    return { ...view, at };
  }
  function request(placement: string) {
    const event = new MessageEvent("message", { data: { type: "homepage-preview:locate", placement }, origin: window.location.origin });
    Object.defineProperty(event, "source", { value: outer });
    window.dispatchEvent(event);
  }

  it("捲動時避開固定頁首，標示圖片，幾秒後消失", () => {
    const { at } = open();
    request("life");
    expect(scrollTo).toHaveBeenCalledWith(0, 500 - 80 - 16);
    expect(at("[data-placement='life']")).toHaveAttribute("data-located");
    vi.advanceTimersByTime(3000);
    expect(at("[data-placement='life']")).toHaveAttribute("data-located");
    vi.advanceTimersByTime(2000);
    expect(at("[data-placement='life']")).not.toHaveAttribute("data-located");
  });

  it("一次只標示一個位置，改看別處時重新計時", () => {
    const { at } = open();
    request("life");
    vi.advanceTimersByTime(3000);
    request("cta");
    expect(at("[data-placement='life']")).not.toHaveAttribute("data-located");
    vi.advanceTimersByTime(3000);
    expect(at("[data-placement='cta']")).toHaveAttribute("data-located");
  });

  it("改看找不到的位置時立刻清掉舊標示", () => {
    const { at } = open();
    request("life");
    request("blog-header");
    expect(at("[data-placement='life']")).not.toHaveAttribute("data-located");
  });

  it("無關的訊息不清掉標示", () => {
    const { at } = open();
    request("life");
    request('"],body');
    window.dispatchEvent(new MessageEvent("message", { data: "其他訊息", origin: window.location.origin }));
    expect(at("[data-placement='life']")).toHaveAttribute("data-located");
  });

  it("卸載時清掉標示與計時器", () => {
    const { at, unmount } = open();
    request("life");
    const image = at("[data-placement='life']");
    unmount();
    expect(image).not.toHaveAttribute("data-located");
    // 計時器若還在，到時會把這裡補上的屬性移掉
    image.setAttribute("data-located", "");
    vi.advanceTimersByTime(5000);
    expect(image).toHaveAttribute("data-located");
  });

  it("標示樣式隨草稿預覽載入，不改變版面", () => {
    const { container } = open();
    const css = container.querySelector("style")!.textContent!;
    expect(css).toContain("[data-located]::after");
    expect(css).toContain("position:absolute");
    expect(css).not.toContain("animation");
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
