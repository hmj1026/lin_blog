"use client";

import { useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";

const VIEWS = { edit: "編輯", preview: "預覽" } as const;
type View = keyof typeof VIEWS;
export type DraftWorkspaceHandle = { showEdit: () => void; showPreview: () => void };

/**
 * 草稿的編輯區與預覽：畫面夠寬時並排，較窄時以固定在上方的按鈕切換，不必捲過整份表單才看得到預覽。
 */
export function DraftWorkspace({ children, preview, ref }: { children: ReactNode; preview: ReactNode; ref?: Ref<DraftWorkspaceHandle> }) {
  const [view, setView] = useState<View>("edit");
  const root = useRef<HTMLDivElement>(null);
  const editScroll = useRef(0);

  /** 切回編輯區但不還原捲動位置，由呼叫端捲到要編輯的欄位。 */
  const showEdit = () => flushSync(() => setView("edit"));
  function show(next: View) {
    if (next === view) return;
    if (next === "preview") editScroll.current = window.scrollY;
    // 先換好內容再捲動，頁面高度才正確
    flushSync(() => setView(next));
    if (next === "preview") root.current?.scrollIntoView({ block: "start" });
    else window.scrollTo(0, editScroll.current);
  }
  /** 寬畫面預覽本來就在旁邊，不動頁面；窄畫面切過去，原本聚焦的按鈕隨編輯區隱藏，焦點移到切換鈕。 */
  function showPreview() {
    if (window.matchMedia?.("(min-width: 1024px)").matches) return;
    show("preview");
    root.current?.querySelector<HTMLElement>("[data-view=preview]")?.focus({ preventScroll: true });
  }
  useImperativeHandle(ref, () => ({ showEdit, showPreview }));

  return (
    // 發布檢查出未填的欄位時（checkValidity 觸發 invalid），先切回編輯區，欄位才能取得焦點
    <div ref={root} className="scroll-mt-4" onInvalidCapture={showEdit}>
      {/* 手機左上角是選單按鈕，切換鈕靠右 */}
      <div role="group" aria-label="編輯或預覽"
        className="sticky top-4 z-20 mb-4 ml-auto flex w-fit gap-1 rounded-lg border border-line bg-surface p-1 shadow-card lg:hidden">
        {(Object.keys(VIEWS) as View[]).map((key) => (
          <Button key={key} type="button" size="sm" variant={key === view ? "primary" : "ghost"} aria-pressed={key === view} data-view={key}
            onClick={() => show(key)}>
            {VIEWS[key]}
          </Button>
        ))}
      </div>
      <div className="grid items-start lg:grid-cols-2 lg:gap-4">
        <div className={`min-w-0 ${view === "edit" ? "" : "max-lg:hidden"}`}>{children}</div>
        {/* 不用 display: none：預覽的寬度與捲動位置會歸零 */}
        <div className={`min-w-0 lg:sticky lg:top-4 ${view === "preview" ? "" : "max-lg:invisible max-lg:h-0 max-lg:overflow-hidden"}`}>
          {preview}
        </div>
      </div>
    </div>
  );
}
