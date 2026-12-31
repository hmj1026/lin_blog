"use client";

import { PlainButton } from "@/components/ui/button";
import { useEffect, useMemo, useRef, useState } from "react";
import { getScrollBehavior } from "@/lib/scroll-behavior";
import type { TocItem } from "@/lib/utils/toc";
import {
  buildRawPostSrcDoc,
  RAW_HTML_FRAME_HEIGHT_MESSAGE as HEIGHT_MESSAGE,
  RAW_HTML_FRAME_HEIGHT_REQUEST_MESSAGE as HEIGHT_REQUEST_MESSAGE,
  RAW_HTML_FRAME_SCROLL_MESSAGE as SCROLL_MESSAGE,
  RAW_HTML_FRAME_SCROLL_RESULT_MESSAGE as SCROLL_RESULT_MESSAGE,
  RAW_HTML_FRAME_NAVIGATE_MESSAGE as NAVIGATE_MESSAGE,
} from "@/lib/frontend/raw-srcdoc";

type RawHtmlPostFrameProps = {
  html: string;
  tocItems: TocItem[];
  showRawHtmlToc?: boolean;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  onNavigate?: (href: string) => void;
  /** 草稿預覽用：內容要求導頁時不理會。 */
  navigationDisabled?: boolean;
};

// 捲動時預留給站台 sticky header 的高度（px）
const SCROLL_HEADER_OFFSET = 80;

/**
 * 原始 HTML 文章的隔離渲染元件：
 * - 以 <iframe sandbox="allow-scripts" srcDoc> 呈現內容（瀏覽器原生雙向 CSS 隔離）
 * - 不啟用 allow-same-origin / allow-top-navigation
 * - 監聽 iframe postMessage 回報的高度以自動調整；ToC 點擊改以 postMessage 通知 iframe 捲動
 */
export function RawHtmlPostFrame({
  html, tocItems, showRawHtmlToc = false, scrollContainerRef, onNavigate, navigationDisabled = false,
}: RawHtmlPostFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(600);
  const srcDoc = useMemo(() => buildRawPostSrcDoc(html), [html]);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      // 安全檢查：sandbox iframe（無 allow-same-origin）origin 為 "null"，
      // 因此以 event.source 比對本 iframe 的 contentWindow + 訊息型別驗證，
      // 忽略其他來源偽造的訊息。
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const data = event.data as { type?: unknown; height?: unknown; offset?: unknown; href?: unknown };
      if (data && data.type === HEIGHT_MESSAGE && typeof data.height === "number") {
        setHeight(Math.max(200, Math.ceil(data.height)));
      } else if (data && data.type === SCROLL_RESULT_MESSAGE && typeof data.offset === "number") {
        const iframeTop = iframeRef.current.getBoundingClientRect().top;
        const container = scrollContainerRef?.current;
        if (scrollContainerRef && !container) return;
        const origin = container
          ? container.scrollTop - container.getBoundingClientRect().top - container.clientTop
          : window.scrollY - SCROLL_HEADER_OFFSET;
        (container ?? window).scrollTo({
          top: Math.max(0, origin + iframeTop + data.offset),
          behavior: getScrollBehavior(),
        });
      } else if (data && data.type === NAVIGATE_MESSAGE && typeof data.href === "string") {
        // 連結來自已消毒內容（限 http/https/mailto/tel）；父頁面於此代為導覽（sandbox 內被擋）。
        if (!navigationDisabled && /^(https?|mailto|tel):/i.test(data.href)) {
          if (onNavigate) onNavigate(data.href);
          else window.location.href = data.href;
        }
      }
    }
    window.addEventListener("message", onMessage);
    // 握手：iframe 首次載入時 push 的高度訊息可能早於本 listener 附掛而丟失
    // （SSR 的 iframe 在 hydration 前就開始載入），這裡主動請求 iframe 重報。
    // 若 iframe 尚未載入完成，此請求會落空，但 iframe 載入後的初始 push
    // 會抵達已附掛的 listener，兩種順序皆有涵蓋。
    iframeRef.current?.contentWindow?.postMessage({ type: HEIGHT_REQUEST_MESSAGE }, "*");
    return () => window.removeEventListener("message", onMessage);
  }, [scrollContainerRef, onNavigate, navigationDisabled]);

  function scrollToHeading(id: string) {
    iframeRef.current?.contentWindow?.postMessage({ type: SCROLL_MESSAGE, id }, "*");
  }

  return (
    <div className="space-y-4">
      {/* 系統目錄（opt-in）維持標準 section-shell 寬度，位於寬版 iframe 正上方，不佔用 iframe 旁的固定欄位 */}
      {showRawHtmlToc && tocItems.length >= 2 && (
        <div className="section-shell">
          <nav
            className="inline-toc rounded-2xl border border-line bg-white p-6 shadow-card dark:bg-base-100 dark:border-base-200"
            aria-label="目錄"
          >
            <div className="mb-4 text-lg font-bold text-primary dark:text-amber-200">目錄</div>
            <ol className="space-y-2">
              {tocItems.map((item) => (
                <li key={item.id} className={item.level === 3 ? "ml-6" : ""}>
                  <PlainButton
                    type="button"
                    onClick={() => scrollToHeading(item.id)}
                    className="text-left text-primary transition-colors hover:text-purple dark:text-stone-200 dark:hover:text-violet-400"
                  >
                    {item.text}
                  </PlainButton>
                </li>
              ))}
            </ol>
          </nav>
        </div>
      )}
      {/* iframe 內容階段：接近 layout viewport 寬度的 gutter 外框，不受 section-shell max-width 限制 */}
      <div className="mx-auto w-[calc(100%-32px)] max-w-full">
        <iframe
          ref={iframeRef}
          title="post-content"
          sandbox="allow-scripts"
          srcDoc={srcDoc}
          className="w-full rounded-3xl border border-line bg-white shadow-card"
          // 上下邊框各 1px 計入高度；少算時 iframe 會多出 2px 可捲動，吃掉使用者第一次滾動。
          style={{ height: height + 2 }}
        />
      </div>
    </div>
  );
}
