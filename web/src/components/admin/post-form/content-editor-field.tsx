"use client";

import { containsScriptTag } from "@/lib/utils/detect-rich-html";
import dynamic from "next/dynamic";
import { useRef } from "react";
import { Button, PlainButton } from "@/components/ui/button";
import { RawHtmlField } from "./raw-html-field";
import { ModeSelector, type AuthoringMode } from "./mode-selector";

const TiptapEditor = dynamic(
  () => import("@/components/admin/tiptap-editor").then((m) => m.TiptapEditor),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-[360px] animate-pulse admin-card" />
    ),
  }
);

type ContentEditorFieldProps = {
  authoringMode: AuthoringMode;
  onModeChange: (mode: AuthoringMode) => void;
  pendingSwitchTarget: AuthoringMode | null;
  onConfirmPendingSwitch: () => void;
  onCancelPendingSwitch: () => void;
  content: string;
  onContentChange: (value: string) => void;
  allowRawHtml: boolean;
  showRawHtmlToc: boolean;
  onShowRawHtmlTocChange: (value: boolean) => void;
  showRichHtmlWarning: boolean;
  error?: string;
};

export function ContentEditorField({
  authoringMode,
  onModeChange,
  pendingSwitchTarget,
  onConfirmPendingSwitch,
  onCancelPendingSwitch,
  content,
  onContentChange,
  allowRawHtml,
  showRawHtmlToc,
  onShowRawHtmlTocChange,
  showRichHtmlWarning,
  error,
}: ContentEditorFieldProps) {
  const describedBy = error ? "post-content-error" : undefined;
  const switchRef = useRef<HTMLDivElement>(null);

  /** 取消切換並把焦點還給觸發切換的控制項。 */
  function cancelSwitch() {
    const target = switchRef.current?.querySelector<HTMLInputElement>(`input[value="${pendingSwitchTarget}"]`);
    onCancelPendingSwitch();
    target?.focus();
  }

  return (
    <div className="space-y-2">
      <div ref={switchRef} className="space-y-2" onKeyDown={(event) => {
        if (!pendingSwitchTarget || event.key !== "Escape" || event.nativeEvent.isComposing) return;
        // 只取消切換，不讓外層視窗一起關閉
        event.preventDefault();
        event.stopPropagation();
        cancelSwitch();
      }}>
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold text-primary">內容</div>
          <ModeSelector mode={authoringMode} onChange={onModeChange} />
        </div>
        {pendingSwitchTarget && (
          <div
            data-testid="mode-switch-warning"
            className="rounded-xl border border-warning-line bg-warning-soft p-3 text-sm text-warning"
          >
            <p>
              切換為「視覺編輯器」將不可逆地剝除區塊結構與 inline 樣式（<code>&lt;div&gt;</code>
              、<code>style=</code>、<code>&lt;style&gt;</code>），且會在後續視覺編輯與儲存時持續套用嚴格
              sanitize。此動作無法還原，請確認是否繼續切換。
            </p>
            <div className="mt-2 flex gap-2">
              <Button type="button" size="sm" onClick={onConfirmPendingSwitch}>
                確認切換
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={cancelSwitch}>
                取消
              </Button>
            </div>
          </div>
        )}
      </div>
      {allowRawHtml ? (
        <RawHtmlField
          showRawHtmlToc={showRawHtmlToc}
          value={content}
          onChange={onContentChange}
          invalid={Boolean(error)}
          describedBy={describedBy}
        />
      ) : (
        <TiptapEditor
          id="post-content"
          value={content}
          onChange={onContentChange}
          invalid={Boolean(error)}
          describedBy={describedBy}
        />
      )}
      {error ? (
        <p id="post-content-error" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {allowRawHtml ? (
        <>
          <p className="text-xs text-warning">
            原始 HTML 模式：內容以純文字 HTML 儲存並保留自訂樣式，僅移除 &lt;script&gt;、事件屬性與危險 CSS；
            前台以隔離 iframe 呈現，站台全域樣式不影響本文、本文樣式也不外洩；目錄僅支援點擊跳轉（無捲動高亮）。
          </p>
          <div className="space-y-1">
            <label
              htmlFor="post-show-raw-html-toc"
              className="flex items-center gap-2 text-sm text-primary"
            >
              <input
                id="post-show-raw-html-toc"
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={showRawHtmlToc}
                onChange={(e) => onShowRawHtmlTocChange(e.target.checked)}
              />
              顯示系統自動目錄
            </label>
            <p className="text-xs text-base-300">
              你也可以自行在 HTML 內容中提供目錄；未啟用此選項時，系統不會自動產生目錄。
            </p>
          </div>
        </>
      ) : (
        <p className="text-xs text-base-300">內容會以 HTML 字串儲存，儲存時 server 會做 sanitize。</p>
      )}
      {containsScriptTag(content) && (
        <div role="status" className="rounded-lg border border-warning-line bg-warning-soft p-2 text-xs text-warning">
          內容含 &lt;script&gt;，儲存時會被移除；由它產生的畫面會變成空白。
        </div>
      )}
      {!allowRawHtml && showRichHtmlWarning && (
        <div
          data-testid="rich-html-warning"
          className="rounded-lg border border-warning-line bg-warning-soft p-2 text-xs text-warning"
        >
          <p>
            偵測到內容含有區塊結構或自訂樣式（例如 &lt;div&gt;、style=、&lt;style&gt;）；
            一般模式會不可逆地剝除區塊結構與 inline 樣式。
          </p>
          <PlainButton
            type="button"
            className="mt-1 font-semibold underline"
            onClick={() => onModeChange("raw")}
          >
            切換為原始 HTML 模式
          </PlainButton>
        </div>
      )}
    </div>
  );
}
