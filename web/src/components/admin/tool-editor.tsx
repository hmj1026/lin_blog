"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";
import { toolPublishProblems, type Tool, type ToolPublishProblem } from "@/modules/tools/client";
import { ConfirmationDialog } from "./confirmation-dialog";
import { ContentEditorFrame } from "./content-editor/content-editor-frame";
import { DraftToolbar } from "./draft-toolbar";
import { RevisionHistory } from "./revision-history";
import { CommonFields } from "./tool-editor/common-fields";
import { ContentSections } from "./tool-editor/content-sections";
import { focus, InvalidFields } from "./tool-editor/field";
import { SettingsPanel } from "./tool-editor/settings-panel";
import { ToolActions } from "./tool-editor/tool-actions";
import { useDraft, type DraftState } from "./use-draft";

type Props = {
  id: string;
  initial: Tool;
  draft: DraftState<Tool>;
  publicRevision: number;
  published: boolean;
  posts: { id: string; title: string }[];
};

export function ToolEditor({ id, initial, draft, publicRevision, published, posts }: Props) {
  const router = useRouter();
  const [tool, setTool] = useState<Tool>(() => draft?.content ?? initial);
  const [listed, setListed] = useState(published);
  const [problems, setProblems] = useState<ToolPublishProblem[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  /** 下架後草稿與公開版本都已改變，重新載入前不可再編輯。 */
  const [needsReload, setNeedsReload] = useState(false);
  const state = useDraft({
    url: `/api/tools/${id}/draft`,
    content: tool,
    draft,
    publicRevision,
    onPublicChanged: (success) => {
      if (success) setListed(true);
      router.refresh();
    },
  });
  const updateContent = (patch: Record<string, unknown>) =>
    setTool((previous) => ({ ...previous, content: { ...previous.content, ...patch } } as Tool));
  const updateSlug = (slug: string) => setTool((previous) => ({ ...previous, slug }));
  const firstErrorField = state.problems[0]?.field ?? state.actionErrorField ?? state.failureField;
  useEffect(() => {
    if (firstErrorField) focus(firstErrorField);
  }, [firstErrorField]);
  const displayedProblems = state.problems.length ? state.problems : problems;
  const invalidFields = new Set(displayedProblems.map(({ field }) => field));

  function validate() {
    const found = toolPublishProblems(tool);
    setProblems(found);
    if (found.length) focus(found[0].field);
    return found.length === 0;
  }

  /** 下架或刪除；失敗時顯示原因並回傳 null。 */
  async function send(method: "DELETE" | "POST", suffix: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/tools/${id}${suffix}`, { method });
      const result = await parseApiResponse<{ slug?: string }>(response);
      if (isApiSuccess(response, result)) return result.data;
      setError(getApiErrorMessage(result, "操作失敗，請稍後再試"));
    } catch (cause) {
      setError(requestErrorMessage(cause, "操作失敗，請稍後再試"));
    } finally {
      setBusy(false);
    }
    return null;
  }

  async function unpublish() {
    const result = await send("POST", "/unpublish");
    if (!result) return;
    setListed(false);
    setNeedsReload(true);
    // 草稿代稱被其他工具占用時，伺服器保留原代稱
    setNotice(result.slug && result.slug !== tool.slug
      ? `工具已下架。目前代稱是「${result.slug}」，與草稿的「${tool.slug}」不同。請重新載入以繼續編輯。`
      : "工具已下架，請重新載入以繼續編輯。");
  }

  async function remove() {
    if (await send("DELETE", "")) router.push("/admin/tools");
    else setDeleting(false);
  }

  function preview() {
    // 儲存後才開啟會被瀏覽器當成彈出視窗擋下，先開空白分頁
    const tab = window.open("", "_blank");
    if (!tab) return setError("瀏覽器擋下了預覽分頁，請允許彈出視窗後再試");
    tab.opener = null;
    void (async () => {
      if (state.dirty && !(await state.save())) return tab.close();
      tab.location.href = `/admin/tools/${encodeURIComponent(id)}/preview`;
    })();
  }

  const locked = !state.hydrated || needsReload;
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
            saving: state.busy !== null,
            onSubmit: () => { if (state.dirty) void state.save(); },
          }}
          status={(
            <div className="space-y-3">
              {!needsReload && (
                <DraftToolbar draft={state} canPublish validate={validate} allowPublishWithoutDraft={!listed}
                  publishLabel={listed ? "發布更新" : "上架"} />
              )}
              <ToolActions problems={displayedProblems} notice={notice} error={error}
                publicSlug={listed ? initial.slug : null} canDelete={tool.kind !== "CALCULATOR"} busy={busy}
                canUnpublish={!state.dirty && state.busy === null} reload={state.unsaved.reloadDiscardingChanges}
                unpublish={() => void unpublish()} deleteTool={() => setDeleting(true)} />
            </div>
          )}
          main={(
            <fieldset disabled={locked} className="min-w-0 space-y-5">
              <CommonFields tool={tool} updateContent={updateContent} />
              <ContentSections tool={tool} updateContent={updateContent} />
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
