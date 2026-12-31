import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { RawHtmlPostFrame } from "@/components/raw-html-post-frame";
import type { TocItem } from "@/lib/utils/toc";

const twoTocItems: TocItem[] = [
  { id: "first", text: "First", level: 2 },
  { id: "second", text: "Second", level: 2 },
];

const oneTocItem: TocItem[] = [{ id: "first", text: "First", level: 2 }];

describe("RawHtmlPostFrame", () => {
  it("does not render the system TOC when showRawHtmlToc is omitted, even with >=2 headings", () => {
    render(<RawHtmlPostFrame html="<p>content</p>" tocItems={twoTocItems} />);

    expect(screen.queryByRole("navigation", { name: "目錄" })).not.toBeInTheDocument();
  });

  it("does not render the system TOC when showRawHtmlToc is false, even with >=2 headings", () => {
    render(<RawHtmlPostFrame html="<p>content</p>" tocItems={twoTocItems} showRawHtmlToc={false} />);

    expect(screen.queryByRole("navigation", { name: "目錄" })).not.toBeInTheDocument();
  });

  it("renders the system TOC when showRawHtmlToc is true and there are >=2 headings", () => {
    render(<RawHtmlPostFrame html="<p>content</p>" tocItems={twoTocItems} showRawHtmlToc={true} />);

    expect(screen.getByRole("navigation", { name: "目錄" })).toBeInTheDocument();
  });

  it("does not render the system TOC when showRawHtmlToc is true but fewer than 2 headings", () => {
    render(<RawHtmlPostFrame html="<p>content</p>" tocItems={oneTocItem} showRawHtmlToc={true} />);

    expect(screen.queryByRole("navigation", { name: "目錄" })).not.toBeInTheDocument();
  });

  it("requests the iframe height once mounted so a pre-hydration push is not lost", () => {
    // 回歸鎖定：iframe 首次載入時 push 的高度訊息可能早於 parent listener
    // 附掛而丟失；parent 掛載完成後必須主動向 iframe 請求高度（握手）。
    const postMessageSpy = vi.fn();
    const original = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow");
    Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
      get: () => ({ postMessage: postMessageSpy }),
      configurable: true,
    });

    try {
      render(<RawHtmlPostFrame html="<p>content</p>" tocItems={twoTocItems} />);

      expect(postMessageSpy).toHaveBeenCalledWith(
        { type: "raw-html-frame:reportHeight" },
        "*"
      );
    } finally {
      if (original) Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", original);
    }
  });

  it("posts a scroll message to the iframe when a TOC item is clicked", () => {
    const { container } = render(
      <RawHtmlPostFrame html="<p>content</p>" tocItems={twoTocItems} showRawHtmlToc={true} />
    );

    const iframe = container.querySelector("iframe") as HTMLIFrameElement;
    const postMessageSpy = vi.fn();
    Object.defineProperty(iframe, "contentWindow", {
      value: { postMessage: postMessageSpy },
      configurable: true,
    });

    fireEvent.click(screen.getByRole("button", { name: "First" }));

    expect(postMessageSpy).toHaveBeenCalledWith(
      { type: "raw-html-frame:scrollTo", id: "first" },
      "*"
    );
  });
});

it("預覽只捲動指定容器，僅轉交通過檢查的連結", () => {
  const current = document.createElement("div");
  current.scrollTo = vi.fn();
  current.scrollTop = 30;
  const onNavigate = vi.fn();
  render(<RawHtmlPostFrame html="" tocItems={[]} scrollContainerRef={{ current }} onNavigate={onNavigate} />);
  const source = (screen.getByTitle("post-content") as HTMLIFrameElement).contentWindow;
  for (const href of ["javascript:alert(1)", "https://example.org/"]) {
    fireEvent(window, new MessageEvent("message", { source, data: { type: "raw-html-frame:navigate", href } }));
  }
  expect(onNavigate).toHaveBeenCalledExactlyOnceWith("https://example.org/");
  fireEvent(window, new MessageEvent("message", { source, data: { type: "raw-html-frame:scrollResult", offset: 90 } }));
  expect(current.scrollTo).toHaveBeenCalledWith({ top: 120, behavior: "smooth" });
});

it.each([["mailto:a@example.org", true], ["tel:+88621234", true], ["ftp://example.org/", false], ["javascript:alert(1)", false]])("內容連結 %s 是否由父頁面開啟：%s", (href, opened) => {
  const onNavigate = vi.fn();
  render(<RawHtmlPostFrame html="" tocItems={[]} onNavigate={onNavigate} />);
  const source = (screen.getByTitle("post-content") as HTMLIFrameElement).contentWindow;
  fireEvent(window, new MessageEvent("message", { source, data: { type: "raw-html-frame:navigate", href } }));
  expect(onNavigate.mock.calls).toEqual(opened ? [[href]] : []);
});

it("停用導頁時忽略內容送來的導頁訊息", () => {
  const onNavigate = vi.fn();
  render(<RawHtmlPostFrame html="" tocItems={[]} onNavigate={onNavigate} navigationDisabled />);
  const source = (screen.getByTitle("post-content") as HTMLIFrameElement).contentWindow;
  fireEvent(window, new MessageEvent("message", { source, data: { type: "raw-html-frame:navigate", href: "https://example.org/" } }));
  expect(onNavigate).not.toHaveBeenCalled();
});

it("使用者偏好減少動態時，目錄跳轉不使用平滑捲動", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  try {
    const current = document.createElement("div");
    current.scrollTo = vi.fn();
    render(<RawHtmlPostFrame html="" tocItems={[]} scrollContainerRef={{ current }} />);
    const source = (screen.getByTitle("post-content") as HTMLIFrameElement).contentWindow;
    fireEvent(window, new MessageEvent("message", { source, data: { type: "raw-html-frame:scrollResult", offset: 90 } }));
    expect(current.scrollTo).toHaveBeenCalledWith({ top: 90, behavior: "auto" });
  } finally {
    vi.unstubAllGlobals();
  }
});
