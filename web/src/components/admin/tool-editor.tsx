"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";
import type { Tool } from "@/modules/tools/client";
import { ConfirmationDialog } from "./confirmation-dialog";
import { ContentEditorFrame } from "./content-editor/content-editor-frame";
import { DraftToolbar } from "./draft-toolbar";
import { RevisionHistory } from "./revision-history";
import { CommonFields } from "./tool-editor/common-fields";
import { ContentSections } from "./tool-editor/content-sections";
import { focus, InvalidFields } from "./tool-editor/field";
import { SettingsPanel } from "./tool-editor/settings-panel";
import { ToolActions } from "./tool-editor/tool-actions";
import { useDeferredPreview } from "./tool-editor/use-deferred-preview";
import { useFieldProblems } from "./tool-editor/use-field-problems";
import { useDraft, type DraftState } from "./use-draft";

type Props = {
  id: string;
  initial: Tool;
  draft: DraftState<Tool>;
  publicRevision: number;
  published: boolean;
  /** 公開中的代稱；草稿可能已改成別的。 */
  publicSlug?: string;
  posts: { id: string; title: string }[];
};

export function ToolEditor({ id, initial, draft, publicRevision, published, publicSlug = initial.slug, posts }: Props) {
  const router = useRouter();
  const [tool, setTool] = useState<Tool>(() => draft?.content ?? initial);
  const [listed, setListed] = useState(published);
  // 重新整理帶回不同的上架狀態（別人上架或下架）時跟著更新
  const [seen, setSeen] = useState(published);
  if (seen !== published) {
    setSeen(published);
    setListed(published);
  }
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const state = useDraft({
    url: `/api/tools/${id}/draft`,
    content: tool,
    draft,
    publicRevision,
    expectedPublished: listed,
    onPublicChanged: (success) => {
      if (success) {
        setListed(true);
        setNotice(null);
      }
      router.refresh();
    },
  });
  const updateContent = (patch: Record<string, unknown>) =>
    setTool((previous) => ({ ...previous, content: { ...previous.content, ...patch } } as Tool));
  const updateSlug = (slug: string) => setTool((previous) => ({ ...previous, slug }));
  const { problems, check } = useFieldProblems(tool, state);
  const preview = useDeferredPreview(state, `/admin/tools/${encodeURIComponent(id)}/preview`, setError);
  /** 上架、下架或刪除進行中，輸入會被結果蓋掉。 */
  const locked = !state.hydrated || busy || state.busy === "publish";
  // 只有上架被擋才移動焦點；儲存失敗只標紅，不打斷正在輸入的欄位
  const blockedField = state.problems[0]?.field ?? state.actionErrorField;
  const publishing = state.busy === "publish";
  useEffect(() => {
    // 發布中欄位鎖住，無法取得焦點
    if (blockedField && !publishing) focus(blockedField);
  }, [blockedField, publishing]);
  const invalidFields = new Set(problems.map(({ field }) => field));

  function validate() {
    const first = check();
    if (first) focus(first);
    return !first;
  }

  /** 下架或刪除；失敗時顯示原因並回傳 false。 */
  async function send(method: "DELETE" | "POST", suffix: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/tools/${id}${suffix}`, { method });
      const result = await parseApiResponse<null>(response);
      if (isApiSuccess(response, result)) return true;
      setError(getApiErrorMessage(result, "操作失敗，請稍後再試"));
    } catch (cause) {
      setError(requestErrorMessage(cause, "操作失敗，請稍後再試"));
    } finally {
      setBusy(false);
    }
    return false;
  }

  async function unpublish() {
    if (!await send("POST", "/unpublish")) return;
    setListed(false);
    setNotice("工具已下架，訪客看不到了。");
    router.refresh();
  }

  async function remove() {
    if (await send("DELETE", "")) router.push("/admin/tools");
    else setDeleting(false);
  }

  return (
    <InvalidFields.Provider value={invalidFields}>
      <div className="min-w-0 [&_.ui-button]:min-h-11 [&_.ui-button]:min-w-11 [&_a]:min-h-11 [&_a]:min-w-11">
        <ContentEditorFrame
          testId="tool-editor-form"
          bar={{
            title: "編輯工具",
            listPath: "/admin/tools",
            showPreviewButton: true,
            onPreviewClick: preview,
            extra: (
              <RevisionHistory resource="tool" resourceId={id} name={tool.content.name} unsaved={state.dirty}
                draft={{ revision: state.revision }} onReload={state.unsaved.reloadDiscardingChanges} />
            ),
            message: null,
            saving: locked || state.busy !== null,
            onSubmit: () => { if (state.dirty) void state.save(); },
          }}
          status={(
            <div className="space-y-3">
              <fieldset disabled={busy} className="min-w-0">
                <DraftToolbar draft={state} canPublish validate={validate} allowPublishWithoutDraft={!listed}
                  unpublished={!listed} publishLabel={listed ? "發布更新" : "上架"} />
              </fieldset>
              <ToolActions problems={problems} notice={notice} error={error}
                publicSlug={listed ? publicSlug : null} canDelete={tool.kind !== "CALCULATOR"}
                busy={busy || state.busy === "publish"} canUnpublish={state.busy === null}
                unpublish={() => void unpublish()} deleteTool={() => setDeleting(true)} />
            </div>
          )}
          main={(
            <fieldset disabled={locked} className="min-w-0 space-y-5">
              <CommonFields tool={tool} updateContent={updateContent} />
              <ContentSections tool={tool} updateContent={updateContent} disabled={locked} />
            </fieldset>
          )}
          settings={(
            <fieldset disabled={locked} className="min-w-0 space-y-4">
              <SettingsPanel tool={tool} posts={posts} updateSlug={updateSlug} updateContent={updateContent} />
            </fieldset>
          )}
        >
          <ConfirmationDialog open={deleting} title="刪除工具" description="刪除後工具將不再公開。"
            confirmLabel="確認刪除" pending={busy} onConfirm={() => void remove()}
            onCancel={() => setDeleting(false)} />
        </ContentEditorFrame>
      </div>
    </InvalidFields.Provider>
  );
}
