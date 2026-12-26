"use client";

import { slugError } from "@/lib/validations/slug.schema";
import { formatTaipeiDateTime, formatTaipeiTime, parseTaipeiDateTimeInput } from "@/lib/format";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { isApiSuccess, getApiErrorMessage, requestErrorMessage } from "@/lib/api-client";
import { CASE_INDUSTRY_CODE, VERSION_CONFLICT_CODE } from "@/lib/errors";
import {
  type PostStatus,
  type CategoryOption,
  type TagOption,
  type PostFormData,
  slugify,
  parseJson,
  formatPreviewTime,
} from "./post-form/index";
import { PreviewModal } from "./post-form/preview-modal";
import { type AuthoringMode } from "./post-form/mode-selector";
import { ActionBar } from "./post-form/action-bar";
import { AuthoringPanel } from "./post-form/authoring-panel";
import { SettingsPanel } from "./post-form/settings-panel";
import { detectStrippedRichHtml } from "@/lib/utils/detect-rich-html";
import { SlugChangeNotice } from "@/components/admin/taxonomy-change";
import { contentPath } from "@/lib/utils/url";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";
import { AdminDialog } from "@/components/admin/admin-dialog";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import type { PostType, PostVersionSnapshot } from "@/modules/posts";
import { findBrandNameMentions, keepPrivate, type CaseMetric } from "@/modules/posts/client";
import { CaseFields, type IndustryOption } from "./post-form/case-fields";
import { useStripSaveConfirmation } from "@/components/admin/use-strip-save-confirmation";
import { useBrandMentionConfirmation } from "@/components/admin/use-brand-mention-confirmation";
import { type FieldError, type PostField, fieldElementId } from "./post-form/field-error";

type VersionDetail = {
  id: string;
  title: string;
  excerpt: string;
  content: string;
  snapshot?: PostVersionSnapshot | null;
  allowRawHtml: boolean;
  showRawHtmlToc: boolean;
  editorName: string;
  createdAt: string;
};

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
};

export function AdminPostForm({ mode, postId, initial, categories, tags, industries = [], publishBlockedReason }: Props) {
  const router = useRouter();
  const [industryId, setIndustryId] = useState(initial.industryId ?? "");
  const [metrics, setMetrics] = useState<CaseMetric[]>(initial.metrics ?? []);
  const [brandName, setBrandName] = useState(initial.brandName ?? "");
  const [brandPublic, setBrandPublic] = useState(initial.brandPublic ?? false);
  const [unreadableMetrics, setUnreadableMetrics] = useState(initial.unreadableMetrics ?? 0);
  // 伺服器目前保存的公開狀態，還原版本前據此說明會改為不公開的項目
  const persistedCaseRef = useRef({
    metrics: initial.metrics ?? [], brandName: initial.brandName ?? null, brandPublic: initial.brandPublic ?? false,
  });
  const [pendingType, setPendingType] = useState<PostType | null>(null);
  const brandWarning = useBrandMentionConfirmation();

  // 表單狀態
  const [slug, setSlug] = useState(initial.slug);
  const [title, setTitle] = useState(initial.title);
  const [excerpt, setExcerpt] = useState(initial.excerpt);
  const [content, setContent] = useState(initial.content);
  const [coverImage, setCoverImage] = useState(initial.coverImage ?? "");
  const [coverImageAlt, setCoverImageAlt] = useState(initial.coverImageAlt ?? "");
  const [readingTime, setReadingTime] = useState(initial.readingTime ?? "");
  const [featured, setFeatured] = useState(initial.featured);
  // 文章層級的 authoring mode（單一擁有者）：allowRawHtml 由此推導，不另存分歧欄位。
  const [authoringMode, setAuthoringMode] = useState<AuthoringMode>(
    initial.allowRawHtml ? "raw" : "visual"
  );
  const allowRawHtml = authoringMode === "raw";
  // 每個模式各自的未儲存草稿快照，讓 session 內來回切換不遺失另一模式的編輯內容。
  const draftsRef = useRef<{ visual: string | null; raw: string | null }>({
    visual: initial.allowRawHtml ? null : initial.content,
    raw: initial.allowRawHtml ? initial.content : null,
  });
  const [pendingSwitchTarget, setPendingSwitchTarget] = useState<AuthoringMode | null>(null);
  // 樂觀鎖 token：載入時的 updatedAt，每次成功儲存後以伺服器回傳值更新，避免同一 session 連續儲存誤判衝突。
  const expectedUpdatedAtRef = useRef<string | null>(initial.updatedAt ?? null);
  const persistedStatusRef = useRef<PostStatus>(initial.status);
  const lastAutoSaveCandidateRef = useRef<string | null>(null);
  // 自動儲存失敗後遞增此 nonce 以強制重新觸發自動儲存 effect，讓相同內容得以重試。
  const [autoSaveRetryNonce, setAutoSaveRetryNonce] = useState(0);
  // 連續自動儲存失敗次數：僅暫時性失敗（網路中斷、5xx）重試，且達上限即暫停，避免無限重打 API。
  const autoSaveFailureCountRef = useRef(0);
  const [showRawHtmlToc, setShowRawHtmlToc] = useState(initial.showRawHtmlToc ?? false);
  const [type, setType] = useState(initial.type);
  const [status, setStatus] = useState<PostStatus>(initial.status);
  // 訪客看過的網址（載入時或本次第一次發布）；之後改代稱時在欄位旁說明轉址
  const [publicUrl, setPublicUrl] = useState(initial.status === "PUBLISHED" ? { slug: initial.slug, type: initial.type } : null);
  const [publishedAt, setPublishedAt] = useState(initial.publishedAt ?? "");
  const [categoryIds, setCategoryIds] = useState<string[]>(initial.categoryIds);
  const [tagIds, setTagIds] = useState<string[]>(initial.tagIds);
  // SEO 欄位
  const [seoTitle, setSeoTitle] = useState(initial.seoTitle ?? "");
  const [seoDescription, setSeoDescription] = useState(initial.seoDescription ?? "");
  const [ogImage, setOgImage] = useState(initial.ogImage ?? "");

  // UI 狀態
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // 失敗訊息另外保存，以紅色 alert 呈現
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [timeFormat, setTimeFormat] = useState<"24h" | "12h">("24h");
  const [dirty, setDirty] = useState(false);
  const [showSavePrompt, setShowSavePrompt] = useState(false);
  // 待確認的離開目標路徑：null 表示未顯示離開確認；由返回連結或站內導覽攔截設定。
  const [conflict, setConflict] = useState(false);
  const [validationSummary, setValidationSummary] = useState<string | null>(null);
  // 手動儲存驗證失敗的欄位；每次失敗都是新物件，讓焦點能再次移過去。
  const [fieldError, setFieldError] = useState<FieldError | null>(null);
  const stripConfirmation = useStripSaveConfirmation();
  const [versions, setVersions] = useState<Array<{ id: string; title: string; editorName: string; createdAt: string }> | null>(null);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionDetail, setVersionDetail] = useState<VersionDetail | null>(null);
  const [versionDetailLoading, setVersionDetailLoading] = useState<string | null>(null);
  const [pendingRestoreVersion, setPendingRestoreVersion] = useState<{ id: string; title: string; hidden: string[] } | null>(null);
  const [restoring, setRestoring] = useState(false);
  // 還原後需要讀過才重新載入的事項
  const [restoreNotes, setRestoreNotes] = useState<{ skipped: string[]; warnings: string[] } | null>(null);

  // 表單快照：用來判斷自上次成功儲存以來是否有變更（dirty）
  function buildSnapshot(statusOverride: PostStatus = status) {
    return JSON.stringify({
      slug,
      title,
      excerpt,
      content,
      coverImage,
      coverImageAlt,
      readingTime,
      featured,
      allowRawHtml,
      showRawHtmlToc,
      type,
      status: statusOverride,
      publishedAt,
      categoryIds,
      tagIds,
      seoTitle,
      seoDescription,
      ogImage,
      industryId,
      metrics,
      brandName,
      brandPublic,
      unreadableMetrics,
    });
  }
  const savedSnapshotRef = useRef(buildSnapshot());
  // 永遠反映「最新一次 render 的表單快照」，讓儲存完成時能以請求期間可能產生的最新編輯重算 dirty，
  // 而非請求送出當下的舊快照（避免請求期間的新編輯被誤清 dirty 而遺失）。
  const latestSnapshotRef = useRef(buildSnapshot());

  useEffect(() => {
    latestSnapshotRef.current = buildSnapshot();
    setDirty(latestSnapshotRef.current !== savedSnapshotRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    slug,
    title,
    excerpt,
    content,
    coverImage,
    coverImageAlt,
    readingTime,
    featured,
    authoringMode,
    showRawHtmlToc,
    type,
    status,
    publishedAt,
    categoryIds,
    tagIds,
    seoTitle,
    seoDescription,
    ogImage,
    industryId,
    metrics,
    brandName,
    brandPublic,
    unreadableMetrics,
  ]);

  const unsaved = useUnsavedChanges(dirty);

  const showRichHtmlWarning = useMemo(
    () => !allowRawHtml && detectStrippedRichHtml(content),
    [allowRawHtml, content]
  );

  // 實際套用模式切換：快照離開模式的內容，還原（或以目前內容初始化）目標模式草稿。
  // 切換本身不呼叫任何伺服器 sanitizer，只有儲存時才會 sanitize。
  function performSwitch(target: AuthoringMode) {
    draftsRef.current[authoringMode] = content;
    const nextDraft = draftsRef.current[target] ?? content;
    draftsRef.current[target] = nextDraft;
    setContent(nextDraft);
    setAuthoringMode(target);
  }

  // 模式切換的唯一入口：raw -> visual 且內容含區塊結構/inline 樣式時，先要求使用者確認
  // 才會不可逆地讓視覺 schema／下次儲存的 sanitizer 剝除該結構；visual -> raw 永不遺失，免確認。
  function switchMode(target: AuthoringMode) {
    if (target === authoringMode) return;
    if (authoringMode === "raw" && target === "visual" && detectStrippedRichHtml(content)) {
      setPendingSwitchTarget(target);
      return;
    }
    performSwitch(target);
  }

  function confirmPendingSwitch() {
    if (!pendingSwitchTarget) return;
    performSwitch(pendingSwitchTarget);
    setPendingSwitchTarget(null);
  }

  function cancelPendingSwitch() {
    setPendingSwitchTarget(null);
  }

  function validateBeforeSubmit(): FieldError | null {
    // 先檢查標題：新文章填了標題就會自動產生 slug。
    if (!title.trim()) return { field: "title", message: "請輸入標題" };
    const error = slugError(slug);
    if (error) return { field: "slug", message: error };
    if (!excerpt.trim()) return { field: "excerpt", message: "請輸入摘要" };
    if (!content.trim() || content.trim() === "<p></p>") return { field: "content", message: "請輸入內容" };
    if (publishedAt && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(publishedAt)) {
      return { field: "publishedAt", message: "發佈時間格式不正確" };
    }
    return null;
  }

  useEffect(() => {
    if (fieldError) document.getElementById(fieldElementId(fieldError.field, allowRawHtml))?.focus();
    // 只在新的驗證失敗時移動焦點，切換編輯模式不搶焦點。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldError]);

  function clearFieldError(field: PostField) {
    setFieldError((current) => (current?.field === field ? null : current));
  }

  function formatPublishedAtPreview() {
    if (!publishedAt) return "";
    const date = parseTaipeiDateTimeInput(publishedAt);
    if (Number.isNaN(date.getTime())) return "";
    return formatPreviewTime(date, timeFormat);
  }

  function showError(text: string) {
    setMessage(null);
    setErrorMessage(text);
  }

  // 執行實際儲存（POST/PUT），成功時更新 dirty 快照；不處理導頁或預覽，交由呼叫端決定
  async function performSave(kind: "manual" | "auto" = "manual"): Promise<boolean> {
    setMessage(null);
    setErrorMessage(null);
    const invalid = validateBeforeSubmit();
    // 自動儲存不標示欄位，也不移動焦點。
    if (kind === "manual") setFieldError(invalid);
    if (invalid) {
      setMessage(invalid.message);
      return false;
    }

    if (!allowRawHtml && detectStrippedRichHtml(content)) {
      // 自動儲存為背景流程，不得彈出確認對話框：偵測到會被剝除的區塊結構或
      // inline 樣式時，暫停自動儲存並提示使用者改用手動儲存或原始 HTML 模式。
      if (kind === "auto") {
        showError("偵測到會被剝除的區塊結構或 inline 樣式，已暫停自動儲存；請手動儲存或改用原始 HTML 模式。");
        return false;
      }
      if (!(await stripConfirmation.ask())) return false;
    }

    // 只提醒、不阻擋：內容中的客戶名稱由編輯者判斷
    if (kind === "manual" && type === "CASE" && status !== "DRAFT" && !brandPublic) {
      const places = findBrandNameMentions(brandName, { title, excerpt, content, seoTitle, seoDescription, coverImageAlt, metrics });
      if (places.length && !(await brandWarning.ask(places))) return false;
    }

    setSaving(true);
    try {
      const payload = {
        slug: slug.trim(),
        title: title.trim(),
        excerpt: excerpt.trim(),
        content,
        coverImage: coverImage.trim() ? coverImage.trim() : null,
        coverImageAlt: coverImageAlt.trim() || null,
        readingTime: readingTime.trim() ? readingTime.trim() : null,
        featured,
        allowRawHtml,
        showRawHtmlToc,
        type,
        status: kind === "auto" ? persistedStatusRef.current : status,
        publishedAt: publishedAt ? parseTaipeiDateTimeInput(publishedAt).toISOString() : null,
        categoryIds,
        tagIds,
        seoTitle: seoTitle.trim() ? seoTitle.trim() : null,
        seoDescription: seoDescription.trim() ? seoDescription.trim() : null,
        ogImage: ogImage.trim() ? ogImage.trim() : null,
        // 文章也一併帶上，切換類型不遺失已填資料
        industryId: industryId || null,
        // 有無法讀取的項目時不送出指標，避免儲存時默默丟棄
        ...(unreadableMetrics ? {} : { metrics }),
        brandName: brandName.trim() || null,
        brandPublic,
        // edit 模式帶上樂觀鎖 token；create 模式為 null（後端視為未提供）。
        updatedAt: expectedUpdatedAtRef.current,
      };

      const res =
        mode === "create"
          ? await fetch("/api/posts", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            })
          : await fetch(`/api/posts/${postId}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });

      const json = await parseJson<unknown>(res);
      if (!isApiSuccess(res, json)) {
        // 同為 409 的還有圖片已刪除；只有版本衝突需要停止自動儲存並重新載入
        if (!json.success && json.code === VERSION_CONFLICT_CODE) setConflict(true);
        if (!json.success && json.code === CASE_INDUSTRY_CODE && kind === "manual") {
          setFieldError({ field: "industry", message: getApiErrorMessage(json, "請選擇產業") });
        }
        const saveError = new Error(getApiErrorMessage(json, "儲存失敗")) as Error & { status?: number; shownElsewhere?: boolean };
        saveError.status = res.status;
        // 版本衝突與產業錯誤另有紅色區塊或欄位訊息，不重複以 alert 播報
        saveError.shownElsewhere = !json.success
          && (json.code === VERSION_CONFLICT_CODE || (json.code === CASE_INDUSTRY_CODE && kind === "manual"));
        throw saveError;
      }
      // 以伺服器回傳的新 updatedAt 更新樂觀鎖 token，讓連續儲存不誤判衝突。
      const savedUpdatedAt = (json.data as { updatedAt?: string } | null)?.updatedAt;
      if (savedUpdatedAt) expectedUpdatedAtRef.current = savedUpdatedAt;
      persistedStatusRef.current = payload.status;
      persistedCaseRef.current = {
        metrics: payload.metrics ?? persistedCaseRef.current.metrics, brandName: payload.brandName, brandPublic: payload.brandPublic,
      };
      if (payload.status === "PUBLISHED") setPublicUrl((current) => current ?? { slug: payload.slug, type: payload.type });
      autoSaveFailureCountRef.current = 0;
      // savedSnapshotRef 記錄「實際送出並儲存的快照」；dirty 則以最新快照（含請求期間的新編輯）重算，
      // 讓請求進行中產生的變更仍保持 dirty、續發自動儲存與離開警告，不會被舊快照誤清。
      savedSnapshotRef.current = buildSnapshot(kind === "auto" ? persistedStatusRef.current : status);
      setDirty(latestSnapshotRef.current !== savedSnapshotRef.current);
      const savedAt = new Date();
      setMessage(kind === "auto" ? `上次自動儲存：${formatTaipeiTime(savedAt)}` : "儲存成功");
      setValidationSummary(null);
      return true;
    } catch (error: unknown) {
      const baseMessage = requestErrorMessage(error, "儲存失敗");
      const report = (error as { shownElsewhere?: boolean }).shownElsewhere ? setMessage : showError;
      // 自動儲存僅對「暫時性」失敗（fetch 拋出的網路錯誤 status undefined、或 5xx）重試，
      // 且連續失敗達上限即暫停：4xx（如重複 slug）重送相同內容必然再失敗，不應無限重打 API；
      // 版本衝突（409）另由 conflict 旗標阻擋自動儲存，不會在此重試。
      if (kind === "auto") {
        const errorStatus = (error as { status?: number }).status;
        const transient = errorStatus === undefined || errorStatus >= 500;
        autoSaveFailureCountRef.current += 1;
        if (transient && autoSaveFailureCountRef.current < 3) {
          lastAutoSaveCandidateRef.current = null;
          setAutoSaveRetryNonce((nonce) => nonce + 1);
          report(baseMessage);
        } else {
          report(`${baseMessage}（自動儲存已暫停，請手動儲存）`);
        }
      } else {
        report(baseMessage);
      }
      return false;
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (mode !== "edit" || !postId || !dirty || saving || conflict || persistedStatusRef.current !== "DRAFT") return;
    const candidate = buildSnapshot();
    if (candidate === lastAutoSaveCandidateRef.current || validateBeforeSubmit()) return;
    const timer = window.setTimeout(() => {
      lastAutoSaveCandidateRef.current = candidate;
      void performSave("auto");
    }, 1000);
    return () => window.clearTimeout(timer);
    // performSave/buildSnapshot intentionally use the current render snapshot.
    // autoSaveRetryNonce 讓失敗後（表單欄位未變、saving 因批次淨值不變）仍能重新觸發此 effect 排程重試。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, postId, dirty, saving, conflict, autoSaveRetryNonce, slug, title, excerpt, content, coverImage, coverImageAlt, readingTime, featured, authoringMode, showRawHtmlToc, type, status, publishedAt, categoryIds, tagIds, seoTitle, seoDescription, ogImage, industryId, metrics, brandName, brandPublic, unreadableMetrics]);

  const listPath = type === "CASE" ? "/admin/cases" : "/admin/posts";
  const noun = type === "CASE" ? "案例" : "文章";

  /** 既有內容換類型會改變網址與顯示位置，先說明。 */
  function handleTypeChange(next: PostType) {
    if (mode === "edit" && next !== type) setPendingType(next);
    else setType(next);
  }

  async function submit() {
    const success = await performSave();
    if (success) {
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
    const success = await performSave();
    if (success) {
      setShowSavePrompt(false);
      setPreviewOpen(true);
    }
  }

  function handleTitleChange(next: string) {
    setTitle(next);
    clearFieldError("title");
    if (!initial.title && (!slug || slug === slugify(title))) handleSlugChange(slugify(next));
  }

  function handleSlugChange(next: string) {
    setSlug(next);
    clearFieldError("slug");
  }

  function handleExcerptChange(next: string) {
    setExcerpt(next);
    clearFieldError("excerpt");
  }

  function handleContentChange(next: string) {
    setContent(next);
    clearFieldError("content");
  }

  function handlePublishedAtChange(next: string) {
    setPublishedAt(next);
    clearFieldError("publishedAt");
  }

  function handleStatusChange(next: PostStatus) {
    if (next === "PUBLISHED") {
      const error = validateBeforeSubmit();
      if (error) {
        setValidationSummary(`發布前請修正：${error.message}`);
        if (error.field === "slug" || error.field === "title" || error.field === "excerpt") {
          document.getElementById(fieldElementId(error.field, allowRawHtml))?.focus();
        }
        return;
      }
    }
    setValidationSummary(null);
    setStatus(next);
  }

  async function toggleVersions() {
    if (versions !== null) {
      setVersions(null);
      return;
    }
    if (!postId) return;
    setVersionsLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/posts/${postId}/versions`);
      const json = await parseJson<Array<{ id: string; title: string; editorName: string; createdAt: string }>>(response);
      if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "版本載入失敗"));
      setVersions(json.data);
    } catch (error) {
      showError(requestErrorMessage(error, "版本載入失敗"));
    } finally {
      setVersionsLoading(false);
    }
  }

  /** 載入（或收合）指定版本的詳情，供管理員在還原前檢視內容與 Raw HTML/TOC 設定。 */
  async function viewVersion(versionId: string) {
    if (!postId) return;
    if (versionDetail?.id === versionId) {
      setVersionDetail(null);
      return;
    }
    setVersionDetailLoading(versionId);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/posts/${postId}/versions/${versionId}`);
      const json = await parseJson<VersionDetail>(response);
      if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "版本詳情載入失敗"));
      setVersionDetail(json.data);
    } catch (error) {
      showError(requestErrorMessage(error, "版本詳情載入失敗"));
    } finally {
      setVersionDetailLoading(null);
    }
  }

  /** 開啟還原確認；案例另列出還原後會改為不公開的項目。 */
  async function askRestore({ id, title }: { id: string; title: string }) {
    let hidden: string[] = [];
    setErrorMessage(null);
    if (type === "CASE" && postId) {
      try {
        const response = await fetch(`/api/posts/${postId}/versions/${id}`);
        const json = await parseJson<VersionDetail>(response);
        if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "版本詳情載入失敗"));
        hidden = keepPrivate(json.data.snapshot ?? {}, persistedCaseRef.current).hidden;
      } catch (error) {
        showError(requestErrorMessage(error, "版本詳情載入失敗"));
        return;
      }
    }
    setPendingRestoreVersion({ id, title, hidden });
  }

  /** 還原到選定版本；成功後整頁重新載入以取得還原後內容與新的樂觀鎖 token。 */
  async function restoreVersion() {
    if (!postId || !pendingRestoreVersion) return;
    setRestoring(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/posts/${postId}/versions/${pendingRestoreVersion.id}`, { method: "POST" });
      const json = await parseJson<{ skippedCategories?: string[]; skippedTags?: string[]; warnings?: string[] }>(response);
      if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "版本還原失敗"));
      const skipped = [...(json.data?.skippedCategories ?? []), ...(json.data?.skippedTags ?? [])];
      const warnings = json.data?.warnings ?? [];
      if (skipped.length === 0 && warnings.length === 0) return unsaved.reloadDiscardingChanges();
      setPendingRestoreVersion(null);
      setRestoreNotes({ skipped, warnings });
    } catch (error) {
      showError(requestErrorMessage(error, "版本還原失敗"));
      setRestoring(false);
      setPendingRestoreVersion(null);
    }
  }

  const estimatedReadingMinutes = useMemo(() => {
    const plainText = content.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    return Math.max(1, Math.ceil(plainText.length / 400));
  }, [content]);

  function toggleCategory(id: string) {
    setCategoryIds((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));
  }

  function toggleTag(id: string) {
    setTagIds((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));
  }

  return (
    <div className="space-y-4">
      <ActionBar
        title={`${mode === "create" ? "新增" : "編輯"}${noun}`}
        listPath={listPath}
        showPreviewButton={mode === "edit" && Boolean(slug.trim())}
        onPreviewClick={handlePreviewClick}
        message={message}
        error={errorMessage}
        saving={saving}
        onSubmit={submit}
        onBackClick={dirty ? () => unsaved.requestLeave(listPath) : undefined}
      />

      {publishBlockedReason
        ? <p className="rounded-xl border border-warning-line bg-warning-soft p-3 text-sm text-warning">排程未發布：{publishBlockedReason}</p>
        : null}

      {validationSummary ? <div role="alert" tabIndex={-1} className="rounded-xl border border-danger-line bg-danger-soft p-3 text-sm text-danger">{validationSummary}</div> : null}
      {conflict ? (
        <div role="alert" className="rounded-xl border border-danger-line bg-danger-soft p-3 text-sm text-danger">
          <p>偵測到版本衝突；自動儲存已停止，請重新載入最新版本後比較本機內容。</p>
          <Button type="button" size="sm" className="mt-2" onClick={unsaved.reloadDiscardingChanges}>重新載入最新版本</Button>
        </div>
      ) : null}
      {mode === "edit" ? (
        <div className="rounded-lg border border-line bg-surface p-3">
          <Button type="button" size="sm" variant="secondary" onClick={toggleVersions} disabled={versionsLoading}>{versionsLoading ? "載入版本中..." : "版本歷史"}</Button>
          {versions?.length === 0 ? <p className="mt-3 text-sm text-base-300">目前沒有版本紀錄</p> : null}
          {versions ? (
            <ul className="mt-3 space-y-2 text-sm">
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
                          {" · "}SEO 標題：{versionDetail.snapshot.seoTitle || "無"} · SEO 說明：{versionDetail.snapshot.seoDescription || "無"} · 分享圖片：{versionDetail.snapshot.ogImage || "無"}
                          {" · "}分類：{versionDetail.snapshot.categories.map(({ name }) => name).join("、") || "無"} · 標籤：{versionDetail.snapshot.tags.map(({ name }) => name).join("、") || "無"}
                        </p>
                      ) : <p>此版本沒有保存封面、閱讀時間、精選、SEO、分類與標籤，還原時維持目前內容。</p>}
                      {versionDetail.snapshot?.metrics ? (
                        <p>
                          產業：{versionDetail.snapshot.industry?.name ?? "無"} · 成果指標：{versionDetail.snapshot.metrics.map((metric) => `${metric.name} ${metric.value}（${metric.public ? "公開" : "不公開"}）`).join("、") || "無"}
                          {" · "}品牌名稱：{versionDetail.snapshot.brandName ? `${versionDetail.snapshot.brandName}（${versionDetail.snapshot.brandPublic ? "公開" : "不公開"}）` : "無"}
                        </p>
                      ) : null}
                      <p className="text-primary">{versionDetail.excerpt}</p>
                      <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded bg-base-100 p-2">{versionDetail.content}</pre>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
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

      {/* 表單 */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* 外層固定存在：切換類型時編輯器不重新掛載 */}
        <div className="min-w-0 space-y-6">
          <AuthoringPanel
            title={title}
            onTitleChange={handleTitleChange}
            slug={slug}
            onSlugChange={handleSlugChange}
            excerpt={excerpt}
            onExcerptChange={handleExcerptChange}
            authoringMode={authoringMode}
            onModeChange={switchMode}
            pendingSwitchTarget={pendingSwitchTarget}
            onConfirmPendingSwitch={confirmPendingSwitch}
            onCancelPendingSwitch={cancelPendingSwitch}
            content={content}
            onContentChange={handleContentChange}
            allowRawHtml={allowRawHtml}
            showRawHtmlToc={showRawHtmlToc}
            onShowRawHtmlTocChange={setShowRawHtmlToc}
            showRichHtmlWarning={showRichHtmlWarning}
            fieldError={fieldError}
            slugNotice={publicUrl && status === "PUBLISHED" && slug.trim() && slug.trim() !== publicUrl.slug ? (
              <p role="status" data-testid="slug-change-notice" className="text-sm text-primary">
                <SlugChangeNotice from={contentPath(publicUrl.slug, publicUrl.type)} to={contentPath(slug.trim(), type)} />
              </p>
            ) : null}
          />
          {type === "CASE" ? (
            <CaseFields
              industries={industries}
              industryId={industryId}
              onIndustryChange={(next) => { setIndustryId(next); clearFieldError("industry"); }}
              industryError={fieldError?.field === "industry" ? fieldError.message : undefined}
              unreadableMetrics={unreadableMetrics}
              onDiscardUnreadable={() => setUnreadableMetrics(0)}
              metrics={metrics}
              onMetricsChange={setMetrics}
              brandName={brandName}
              onBrandNameChange={setBrandName}
              brandPublic={brandPublic}
              onBrandPublicChange={setBrandPublic}
              title={title}
              excerpt={excerpt}
            />
          ) : null}
        </div>
        <SettingsPanel
          type={type}
          onTypeChange={handleTypeChange}
          status={status}
          onStatusChange={handleStatusChange}
          publishedAt={publishedAt}
          onPublishedAtChange={handlePublishedAtChange}
          publishedAtPreview={formatPublishedAtPreview()}
          timeFormat={timeFormat}
          onTimeFormatChange={setTimeFormat}
          coverImage={coverImage}
          onCoverChange={setCoverImage}
          onCoverError={showError}
          coverImageAlt={coverImageAlt}
          onCoverImageAltChange={setCoverImageAlt}
          readingTime={readingTime}
          onReadingTimeChange={setReadingTime}
          featured={featured}
          onFeaturedChange={setFeatured}
          categories={categories}
          categoryIds={categoryIds}
          onCategoryToggle={toggleCategory}
          tags={tags}
          tagIds={tagIds}
          onTagToggle={toggleTag}
          seoTitle={seoTitle}
          onSeoTitleChange={setSeoTitle}
          seoDescription={seoDescription}
          onSeoDescriptionChange={setSeoDescription}
          ogImage={ogImage}
          onOgImageChange={setOgImage}
          previewTitle={title}
          previewDescription={excerpt}
          estimatedReadingMinutes={estimatedReadingMinutes}
          publishedAtError={fieldError?.field === "publishedAt" ? fieldError.message : undefined}
        />
      </div>

      {/* 預覽 Modal */}
      {previewOpen && <PreviewModal slug={slug} onClose={() => setPreviewOpen(false)} />}
      {stripConfirmation.dialog}
      {brandWarning.dialog}
      <ConfirmationDialog open={pendingType !== null} title="轉換內容類型？" confirmLabel="確認轉換"
        description={pendingType
          ? `儲存後公開網址由 ${contentPath(publicUrl?.slug ?? initial.slug, type)} 改為 ${contentPath(slug.trim() || initial.slug, pendingType)}，顯示位置改到${pendingType === "CASE" ? "實戰案例頁，不再出現在文章列表、分類、標籤與 RSS" : "文章列表、分類、標籤與 RSS"}。已填的資料會保留。`
          : ""}
        onConfirm={() => { if (pendingType) setType(pendingType); setPendingType(null); }}
        onCancel={() => setPendingType(null)} />
      {unsaved.dialog}
      <AdminDialog open={restoreNotes !== null} title="已還原版本" onClose={unsaved.reloadDiscardingChanges}
        actions={<div className="mt-6 flex justify-end"><Button type="button" onClick={unsaved.reloadDiscardingChanges}>重新載入文章</Button></div>}>
        {restoreNotes?.skipped.length
          ? <p className="mt-2 text-sm">以下分類或標籤已刪除，沒有還原：{restoreNotes.skipped.join("、")}。如需使用，請先從垃圾桶復原。</p>
          : null}
        {restoreNotes?.warnings.map((warning) => <p key={warning} className="mt-2 text-sm text-warning">{warning}</p>)}
      </AdminDialog>
      <ConfirmationDialog open={Boolean(pendingRestoreVersion)} title="確認還原版本" description={pendingRestoreVersion ? `將文章還原為版本「${pendingRestoreVersion.title}」？目前未儲存的變更將會遺失；還原前已儲存的內容會另存一個版本。網址與發布狀態不變，已刪除的分類與標籤會略過。${type === "CASE" ? restoreDisclosureNotice(pendingRestoreVersion.hidden) : ""}` : ""} confirmLabel="確認還原" pending={restoring} onConfirm={restoreVersion} onCancel={() => setPendingRestoreVersion(null)} />
    </div>
  );
}
