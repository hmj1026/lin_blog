import type { ComponentProps, ReactNode } from "react";
import { ActionBar } from "../post-form/action-bar";

/** 內容編輯頁的外框，只負責排版：上方操作與狀態，左邊主要內容，右邊設定。 */
export function ContentEditorFrame({ testId, bar, status, main, settings, children }: {
  testId?: string;
  bar: ComponentProps<typeof ActionBar>;
  /** 頂列下方的狀態、提示與發布。 */
  status?: ReactNode;
  main: ReactNode;
  settings: ReactNode;
  /** 對話框。 */
  children?: ReactNode;
}) {
  return (
    <div className="space-y-4" data-testid={testId}>
      <ActionBar {...bar} />
      {status}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* 外層固定存在：主要內容增減欄位時編輯器不重新掛載 */}
        <div className="min-w-0 space-y-6">{main}</div>
        {settings}
      </div>
      {children}
    </div>
  );
}
