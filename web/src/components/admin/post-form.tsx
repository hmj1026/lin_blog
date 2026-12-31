"use client";

import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { formatTaipeiDateTime, parseTaipeiDateTimeInput } from "@/lib/format";
import { contentPath } from "@/lib/utils/url";
import { AdminDialog } from "@/components/admin/admin-dialog";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { DraftToolbar } from "@/components/admin/draft-toolbar";
import { LeftoverDraftNotice } from "@/components/admin/post-form/leftover-draft-notice";
import type { DraftMeta } from "@/components/admin/use-draft";
import { SlugChangeNotice } from "@/components/admin/taxonomy-change";
import { ContentEditorFrame } from "./content-editor/content-editor-frame";
import { CONTENT_FIELDS } from "./content-editor/fields";
import { AuthoringPanel } from "./post-form/authoring-panel";
import { CaseFields, type IndustryOption } from "./post-form/case-fields";
import { fieldElementId } from "./post-form/field-error";
import { PreviewModal } from "./post-form/preview-modal";
import { SettingsPanel } from "./post-form/settings-panel";
import type { CategoryOption, TagOption, LivePost, PostFormData } from "./post-form/types";
import { usePostAuthoringSession } from "./post-form/use-post-authoring-session";
import { formatPreviewTime } from "./post-form/utils";

/** 還原不會讓目前不公開的內容重新公開；列出會因此改為不公開的項目。 */
function restoreDisclosureNotice(hidden: string[]) {
  const rule = "目前不公開的品牌名稱與指標，還原後維持不公開。舊版標題、摘要與內文若含客戶名稱，仍會公開。";
  return hidden.length ? `${rule}以下項目會改為不公開：${hidden.join("、")}。需要公開時，請回編輯畫面重新勾選並確認授權。` : rule;
}

type Props = {
  mode: "create" | "edit";
  postId?: string;
  initial: PostFormData;
  categories: CategoryOption[];
  tags: TagOption[];
  industries?: IndustryOption[];
  /** 排程時間到了卻沒有發布的原因。 */
  publishBlockedReason?: string | null;
  /** 目前公開中的文章才有。 */
  live?: LivePost;
  /** 未公開的文章在公開期間留下的變更。 */
  leftoverDraft?: DraftMeta | null;
};

export function AdminPostForm({ mode, postId, initial, categories, tags, industries = [], publishBlockedReason, live: initialLive, leftoverDraft: initialLeftover }: Props) {
  const [leftoverDraft, setLeftoverDraft] = useState(initialLeftover ?? null);
  const router = useRouter();
  const session = usePostAuthoringSession({ mode, postId, initial, live: initialLive, hasLeftoverDraft: leftoverDraft !== null });
  const { live, authoring, settings, typeChange, publicUrl, dirty, saving, unsaved, validationSummary } = session;
  const { title, slug, excerpt, content, fieldError, allowRawHtml } = authoring;
  const { type, status, publishedAt } = settings;
  const { pendingType } = typeChange;
  const {
    versions, versionsLoading, toggleVersions, versionDetail, versionDetailLoading, viewVersion,
    pendingRestoreVersion, restoring, restoreNotes, askRestore, restoreVersion, cancelRestore,
  } = session.history;
  const [previewOpen, setPreviewOpen] = useState(false);
  const [timeFormat, setTimeFormat] = useState<"24h" | "12h">("24h");
  const [showSavePrompt, setShowSavePrompt] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const listPath = type === "CASE" ? "/admin/cases" : "/admin/posts";
  const noun = type === "CASE" ? "案例" : "文章";

  // 只在新的驗證失敗時移動焦點，切換編輯模式不搶焦點。
  const focusInvalidField = useEffectEvent(() => {
    if (fieldError) document.getElementById(fieldElementId(fieldError.field, allowRawHtml))?.focus();
  });
  useEffect(() => { focusInvalidField(); }, [fieldError]);

  function formatPublishedAtPreview() {
    if (!publishedAt) return "";
    const date = parseTaipeiDateTimeInput(publishedAt);
    if (Number.isNaN(date.getTime())) return "";
    return formatPreviewTime(date, timeFormat);
  }

  async function submit() {
    const success = await session.save();
    // 未發布的變更儲存後留在原頁，才能接著發布；儲存期間又有輸入時也留下
    if (success && !live && !(mode === "edit" && session.changedDuringSave())) {
      router.push(listPath as never);
      router.refresh();
    }
  }

  function handlePreviewClick() {
    if (dirty) {
      setShowSavePrompt(true);
      return;
    }
    setPreviewOpen(true);
  }

  async function saveAndPreview() {
    const success = await session.save();
    if (success) {
      setShowSavePrompt(false);
      setPreviewOpen(true);
    }
  }

  const estimatedReadingMinutes = useMemo(() => {
    const plainText = content.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    return Math.max(1, Math.ceil(plainText.length / 400));
  }, [content]);

  const notices = (
    <>
      {session.draftToolbar && (
        <>
          <p className="text-sm text-base-300">這篇{noun}目前公開中。編輯會自動存成未發布的變更，按「發布」後訪客才看得到。</p>
          <DraftToolbar {...session.draftToolbar} canPublish />
        </>
      )}

      {leftoverDraft && postId ? <LeftoverDraftNotice postId={postId} draft={leftoverDraft} noun={noun} onDiscarded={() => {
        setLeftoverDraft(null);
        session.announce("已捨棄殘留的變更");
      }} /> : null}

      {publishBlockedReason
        ? <p className="rounded-xl border border-warning-line bg-warning-soft p-3 text-sm text-warning">排程未發布：{publishBlockedReason}</p>
        : null}

      {validationSummary ? <div role="alert" tabIndex={-1} className="rounded-xl border border-danger-line bg-danger-soft p-3 text-sm text-danger">{validationSummary}</div> : null}
      {session.conflict ? (
        <div role="alert" className="rounded-xl border border-danger-line bg-danger-soft p-3 text-sm text-danger">
          <p>偵測到版本衝突；自動儲存已停止，請重新載入最新版本後比較本機內容。</p>
          <Button type="button" size="sm" className="mt-2" onClick={() => unsaved.requestReloadLatest("重新載入最新版本")}>重新載入最新版本</Button>
        </div>
      ) : null}
      {versions ? (
        <section aria-label="變更紀錄" className="rounded-lg border border-line bg-surface p-3">
          {versions.length === 0 ? <p className="text-sm text-base-300">目前沒有版本紀錄</p> : (
            <ul className="space-y-2 text-sm">
              {versions.map((version) => (
                <li key={version.id} className="rounded-lg border border-line p-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{version.title}</strong>
                    <span className="text-base-300">{version.editorName} · {formatTaipeiDateTime(new Date(version.createdAt))}</span>
                    <Button type="button" size="sm" variant="ghost" onClick={() => viewVersion(version.id)} disabled={versionDetailLoading !== null}>
                      {versionDetail?.id === version.id ? "收合" : versionDetailLoading === version.id ? "載入中..." : "檢視"}
                    </Button>
                    <Button type="button" size="sm" variant="secondary" onClick={() => askRestore(version)} disabled={restoring}>
                      還原
                    </Button>
                  </div>
                  {versionDetail?.id === version.id ? (
                    <div className="mt-2 space-y-1 text-xs text-base-300">
                      <p>Raw HTML：{versionDetail.allowRawHtml ? "啟用" : "停用"} · TOC：{versionDetail.showRawHtmlToc ? "顯示" : "隱藏"}</p>
                      {versionDetail.snapshot ? (
                        <p>
                          網址代稱：{versionDetail.snapshot.slug}（還原時不變更）· 封面：{versionDetail.snapshot.coverImage || "無"} · 封面替代文字：{versionDetail.snapshot.coverImageAlt || "無"} · 閱讀時間：{versionDetail.snapshot.readingTime || "無"} · 精選：{versionDetail.snapshot.featured ? "是" : "否"}
                          {" · "}搜尋標題：{versionDetail.snapshot.seoTitle || "無"} · 搜尋描述：{versionDetail.snapshot.seoDescription || "無"} · 分享圖片：{versionDetail.snapshot.ogImage || "無"}
                          {" · "}分類：{versionDetail.snapshot.categories.map(({ name }) => name).join("、") || "無"} · 標籤：{versionDetail.snapshot.tags.map(({ name }) => name).join("、") || "無"}
                        </p>
                      ) : <p>此版本沒有保存封面、閱讀時間、精選、SEO、分類與標籤，還原時維持目前內容。</p>}
                      {versionDetail.snapshot?.metrics ? (
                        <p>
                          產業：{versionDetail.snapshot.industry?.name ?? "無"} · 成果指標：{versionDetail.snapshot.metrics.map((metric) => `${metric.name} ${metric.value}（${metric.public ? "公開" : "不公開"}）`).join("、") || "無"}
                          {" · "}統計期間：{versionDetail.snapshot.casePeriod || "無"} · 案例封面：{versionDetail.snapshot.caseCoverImage || "無"} · 案例封面替代文字：{versionDetail.snapshot.caseCoverImageAlt || "無"}
                          {" · "}品牌名稱：{versionDetail.snapshot.brandName ? `${versionDetail.snapshot.brandName}（${versionDetail.snapshot.brandPublic ? "公開" : "不公開"}）` : "無"}
                        </p>
                      ) : null}
                      <p className="text-primary">{versionDetail.excerpt}</p>
                      <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-sm bg-base-100 p-2">{versionDetail.content}</pre>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {/* 未儲存變更時點擊預覽的提示 */}
      {showSavePrompt && (
        <div
          data-testid="save-first-prompt"
          className="rounded-xl border border-warning-line bg-warning-soft p-3 text-sm text-warning"
        >
          <p>表單有尚未儲存的變更，預覽只會顯示最近一次成功儲存的內容。</p>
          <div className="mt-2 flex gap-2">
            <Button type="button" size="sm" onClick={saveAndPreview} disabled={saving}>
              {saving ? "儲存中..." : "儲存並預覽"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setShowSavePrompt(false)}
            >
              取消
            </Button>
          </div>
        </div>
      )}
    </>
  );

  return (
    <ContentEditorFrame
      bar={{
        title: `${mode === "create" ? "新增" : "編輯"}${noun}`,
        listPath,
        showPreviewButton: mode === "edit" && Boolean(slug.trim()),
        onPreviewClick: handlePreviewClick,
        extra: mode === "edit" ? (
          <Button type="button" size="sm" variant="ghost" aria-expanded={versions !== null} onClick={toggleVersions} disabled={versionsLoading}>
            {versionsLoading ? "載入中..." : "變更紀錄"}
          </Button>
        ) : null,
        message: session.message,
        statusRef: session.statusRef,
        error: session.errorMessage,
        saving,
        onSubmit: submit,
        onBackClick: dirty ? () => unsaved.requestLeave(listPath) : undefined,
      }}
      status={notices}
      main={
        <>
          <AuthoringPanel
            {...authoring}
            slugNotice={publicUrl && status === "PUBLISHED" && slug.trim() && slug.trim() !== publicUrl.slug ? (
              <p role="status" data-testid="slug-change-notice" className="text-sm text-primary">
                <SlugChangeNotice from={contentPath(publicUrl.slug, publicUrl.type)} to={contentPath(slug.trim(), type)} />
              </p>
            ) : null}
          />
          {CONTENT_FIELDS[type].caseDetails ? <CaseFields industries={industries} {...session.caseFields} /> : null}
        </>
      }
      settings={
        <SettingsPanel
          {...settings}
          onWithdraw={live ? () => setWithdrawing(true) : undefined}
          live={Boolean(live)}
          onStatusChange={(next) => {
            const invalid = settings.onStatusChange(next);
            if (invalid === "slug" || invalid === "title" || invalid === "excerpt") {
              document.getElementById(fieldElementId(invalid, allowRawHtml))?.focus();
            }
          }}
          publishedAtPreview={formatPublishedAtPreview()}
          timeFormat={timeFormat}
          onTimeFormatChange={setTimeFormat}
          categories={categories}
          tags={tags}
          slug={slug}
          title={title}
          excerpt={excerpt}
          estimatedReadingMinutes={estimatedReadingMinutes}
        />
      }
    >
      {/* 預覽 Modal */}
      {previewOpen && <PreviewModal slug={live && publicUrl ? publicUrl.slug : slug} onClose={() => setPreviewOpen(false)} />}
      {session.stripDialog}
      {session.brandDialog}
      <ConfirmationDialog open={pendingType !== null} title="轉換內容類型？" confirmLabel="確認轉換"
        description={pendingType
          ? `${live ? "發布" : "儲存"}後公開網址由 ${contentPath(publicUrl?.slug ?? initial.slug, type)} 改為 ${contentPath(slug.trim() || initial.slug, pendingType)}，顯示位置改到${pendingType === "CASE" ? "實戰案例頁，不再出現在文章列表、分類、標籤與 RSS" : "文章列表、分類、標籤與 RSS"}。已填的資料會保留。`
          : ""}
        onConfirm={typeChange.confirm}
        onCancel={typeChange.cancel} />
      <ConfirmationDialog open={withdrawing} title="改回草稿" confirmLabel="確認改回草稿"
        description={`改回草稿後，訪客看不到這篇${noun}。未發布的變更會成為草稿內容，原本公開的內容可由變更紀錄找回。`}
        onConfirm={() => {
          setWithdrawing(false);
          void session.withdraw();
        }}
        onCancel={() => setWithdrawing(false)} />
      {/* 公開中的文章由 DraftToolbar 顯示 */}
      {live ? null : unsaved.dialog}
      <AdminDialog open={restoreNotes !== null} title="已還原版本" onClose={unsaved.reloadDiscardingChanges}
        actions={<div className="mt-6 flex justify-end"><Button type="button" onClick={unsaved.reloadDiscardingChanges}>重新載入文章</Button></div>}>
        {restoreNotes?.skipped.length
          ? <p className="mt-2 text-sm">以下分類或標籤已刪除，沒有還原：{restoreNotes.skipped.join("、")}。如需使用，請先從垃圾桶復原。</p>
          : null}
        {restoreNotes?.warnings.map((warning) => <p key={warning} className="mt-2 text-sm text-warning">{warning}</p>)}
      </AdminDialog>
      <ConfirmationDialog open={Boolean(pendingRestoreVersion)} title="確認還原版本" description={pendingRestoreVersion ? `${live
          ? `將版本「${pendingRestoreVersion.title}」還原成未發布的變更？公開內容不變，按「發布」後訪客才看得到。${session.draftToolbar?.draft.hasDraft || dirty ? "還原會取代目前未發布的變更，無法復原。" : ""}網址不變`
          : `將文章還原為版本「${pendingRestoreVersion.title}」？目前未儲存的變更將會遺失；還原前已儲存的內容會另存一個版本。網址與發布狀態不變`}，已刪除的分類與標籤會略過。${type === "CASE" ? restoreDisclosureNotice(pendingRestoreVersion.hidden) : ""}` : ""} confirmLabel="確認還原" pending={restoring} onConfirm={restoreVersion} onCancel={cancelRestore} />
    </ContentEditorFrame>
  );
}
