"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { DraftPage } from "@/modules/page-drafts/client";
import { AdminDialog } from "../admin-dialog";
import { AdminFeedback } from "../admin-feedback";
import { DraftPreview } from "../draft-preview";
import { DraftToolbar } from "../draft-toolbar";
import { RevisionHistory } from "../revision-history";
import type { Draft } from "../use-draft";
import { ContentEditorFrame } from "./content-editor-frame";

const LIST_PATH = "/admin/pages";
const SEARCH_FIELDS = [["seoTitle", "SEO 標題"], ["seoDescription", "SEO 說明"]] as const;
type SearchText = Record<(typeof SEARCH_FIELDS)[number][0], string>;

const quoted = (value: string) => (value ? `「${value}」` : "（留空）");

/** 發布會改變的搜尋文字，每項一行。 */
export function describeSearchChanges(before: SearchText, after: SearchText): string[] {
  return SEARCH_FIELDS.flatMap(([key, label]) => {
    const [from, to] = [before[key].trim(), after[key].trim()];
    return from === to ? [] : [`${label}：${quoted(from)}改為${quoted(to)}`];
  });
}

/**
 * 發布確認的內容。headline 是需要確認的改變；有才跳確認框，跳出時把其他會變更的欄位一併列出，
 * 讀者才不會以為只改了上面幾項。
 */
export function describeAllChanges<Values>(headline: string[], before: Values, after: Values,
  others: ReadonlyArray<readonly [string, (values: Values) => unknown]>): string {
  if (!headline.length) return "";
  const comparable = (value: unknown) => JSON.stringify(typeof value === "string" ? value.trim() : value);
  const changed = others.filter(([, pick]) => comparable(pick(before)) !== comparable(pick(after))).map(([label]) => label);
  return [...headline, ...(changed.length ? [`其他修改：${changed.join("、")}`] : [])].join("\n");
}

/** 固定頁面共用的編輯畫面：儲存、預覽、變更紀錄與發布。 */
export function FixedPageFrame({ page, heading, draft, confirmed = (send) => send(), canPublish, validate, publishWarning, onRejected, main, settings, children }: {
  page: DraftPage;
  heading: string;
  draft: Draft;
  /** 送出內容前的確認；使用者取消時不執行。 */
  confirmed?: <T>(send: () => Promise<T>) => Promise<T | undefined>;
  canPublish: boolean;
  /** 發布前檢查；回傳 false 時不送出，並已移到要處理的欄位。 */
  validate: () => boolean;
  /** 發布會造成的改變，每項一行。 */
  publishWarning: string;
  /** 伺服器以特定代碼拒絕發布時呼叫。 */
  onRejected?: (code: string) => void;
  main: ReactNode;
  settings: ReactNode;
  /** 其他對話框。 */
  children?: ReactNode;
}) {
  const [previewing, setPreviewing] = useState(false);
  const guarded = {
    ...draft,
    save: () => confirmed(draft.save),
    replaceWithMine: () => confirmed(draft.replaceWithMine),
    publish: (confirm?: number) => confirmed(() => draft.publish(confirm)),
  };
  return (
    <ContentEditorFrame
      testId={`${page}-editor-form`}
      bar={{
        title: heading,
        listPath: LIST_PATH,
        showPreviewButton: true,
        // 儲存完成後預覽會自行更新
        onPreviewClick() {
          if (!draft.dirty) return setPreviewing(true);
          void confirmed(() => {
            setPreviewing(true);
            return draft.save();
          });
        },
        extra: <RevisionHistory resource={page} name={heading} size="sm" unsaved={draft.dirty} draft={{ revision: draft.revision }}
          onReload={draft.unsaved.reloadDiscardingChanges} />,
        message: null,
        saving: draft.busy !== null,
        onSubmit: () => { if (draft.dirty) void guarded.save(); },
      }}
      status={
        <>
          <p className="text-sm text-base-300">編輯會自動儲存為草稿，按「發布」後訪客才看得到。</p>
          <DraftToolbar draft={guarded} canPublish={canPublish} validate={validate} publishWarningTitle="確認發布的變更"
            publishWarning={publishWarning} onRejected={onRejected} />
        </>
      }
      main={main}
      settings={settings}
    >
      <AdminDialog open={previewing} size="large" title={`預覽：${heading}`} onClose={() => setPreviewing(false)}
        actions={<Button type="button" size="sm" variant="ghost" onClick={() => setPreviewing(false)}>關閉</Button>}>
        <div className="space-y-3 overflow-y-auto p-4">
          {(draft.failure && !draft.busy) || draft.conflict
            ? <AdminFeedback tone="error" message="最近的修改尚未儲存，預覽顯示上次儲存的內容。關閉預覽可查看原因。" />
            : null}
          <DraftPreview page={page} version={draft.version} />
        </div>
      </AdminDialog>
      {children}
    </ContentEditorFrame>
  );
}
