"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { getApiErrorMessage, isApiSuccess, requestErrorMessage } from "@/lib/api-client";
import { POST_PUBLIC_CODE, PUBLISH_PROBLEM_CODES, VERSION_CONFLICT_CODE } from "@/lib/errors";
import { formatTaipeiDateTimeInput, formatTaipeiTime, parseTaipeiDateTimeInput } from "@/lib/format";
import { detectStrippedRichHtml } from "@/lib/utils/detect-rich-html";
import { logger } from "@/lib/logger";
import { slugError } from "@/lib/validations/slug.schema";
import type { PostType, PostVersionSnapshot } from "@/modules/posts";
import { newSlugError, normalizeSlug, slugFromTitle, anonymousCaseWarning, keepPrivate, publishProblems, resolveCaseCover, sharedPeriod, type PublishField } from "@/modules/posts/client";
import { useAuthoringContent } from "../use-authoring-content";
import { useBrandMentionConfirmation } from "../use-brand-mention-confirmation";
import { useDraft } from "../use-draft";
import { STRIPPED_WARNING, useStripSaveConfirmation } from "../use-strip-save-confirmation";
import { leaveReloadNotice, takeReloadNotice } from "../reload-notice";
import { useUnsavedChanges } from "../use-unsaved-changes";
import type { FieldError, PostField } from "./field-error";
import type { LivePost, PostFormData, PostStatus } from "./types";
import { parseJson } from "./utils";

const AUTOSAVE_DELAY_MS = 1000;
const MAX_AUTOSAVE_ATTEMPTS = 3;

type SessionOptions = {
  mode: "create" | "edit";
  postId?: string;
  initial: PostFormData;
  live?: LivePost;
  /** 未公開的文章仍有公開期間留下的變更。 */
  hasLeftoverDraft?: boolean;
};

/** 只收錄可編輯的欄位。內文與模式由編輯器一起管理，版本時間則跟著儲存結果更新。 */
function initialFields(initial: PostFormData) {
  return {
    title: initial.title,
    slug: initial.slug,
    excerpt: initial.excerpt,
    showRawHtmlToc: initial.showRawHtmlToc ?? false,
    type: initial.type,
    status: initial.status,
    publishedAt: initial.publishedAt ?? "",
    coverImage: initial.coverImage ?? "",
    coverImageAlt: initial.coverImageAlt ?? "",
    readingTime: initial.readingTime ?? "",
    featured: initial.featured,
    categoryIds: initial.categoryIds,
    tagIds: initial.tagIds,
    seoTitle: initial.seoTitle ?? "",
    seoDescription: initial.seoDescription ?? "",
    ogImage: initial.ogImage ?? "",
    industryId: initial.industryId ?? "",
    metrics: initial.metrics ?? [],
    unreadableMetrics: initial.unreadableMetrics ?? 0,
    brandName: initial.brandName ?? "",
    brandPublic: initial.brandPublic ?? false,
    // 升級前的案例，公開指標的期間相同時直接帶入；不同時留空，由編輯者統整
    casePeriod: initial.casePeriod ?? sharedPeriod(initial.metrics ?? []),
    caseCoverImage: initial.caseCoverImage ?? "",
    caseCoverImageAlt: initial.caseCoverImageAlt ?? "",
  };
}

type Values = ReturnType<typeof initialFields> & { content: string; allowRawHtml: boolean };

function validateBeforeSubmit({ title, excerpt, content, publishedAt }: Values, slugValidationError: string | null): FieldError | null {
  // 先檢查標題：新文章填了標題就會自動產生 slug。
  if (!title.trim()) return { field: "title", message: "請輸入標題" };
  if (slugValidationError) return { field: "slug", message: slugValidationError };
  if (!excerpt.trim()) return { field: "excerpt", message: "請輸入摘要" };
  if (!content.trim() || content.trim() === "<p></p>") return { field: "content", message: "請輸入內容" };
  if (publishedAt && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(publishedAt)) {
    return { field: "publishedAt", message: "發佈時間格式不正確" };
  }
  return null;
}

/** 無法解析的時間（例如年份輸入到一半超過四位數）照原樣送出，由伺服器回報錯誤。 */
function publishedAtPayload(value: string): string | null {
  if (!value) return null;
  const date = parseTaipeiDateTimeInput(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

function savePayload(values: Values, updatedAt: string | null) {
  const { unreadableMetrics, metrics, casePeriod, ...fields } = values;
  return {
    ...fields,
    slug: fields.slug.trim(),
    title: fields.title.trim(),
    excerpt: fields.excerpt.trim(),
    coverImage: fields.coverImage.trim() || null,
    coverImageAlt: fields.coverImageAlt.trim() || null,
    readingTime: fields.readingTime.trim() || null,
    publishedAt: publishedAtPayload(fields.publishedAt),
    seoTitle: fields.seoTitle.trim() || null,
    seoDescription: fields.seoDescription.trim() || null,
    ogImage: fields.ogImage.trim() || null,
    industryId: fields.industryId || null,
    brandName: fields.brandName.trim() || null,
    caseCoverImage: fields.caseCoverImage.trim() || null,
    caseCoverImageAlt: fields.caseCoverImageAlt.trim() || null,
    // 有無法讀取的項目時不覆寫指標與說明它們的期間。
    ...(unreadableMetrics ? {} : { metrics, casePeriod: casePeriod.trim() || null }),
    updatedAt,
  };
}

/** 未發布的變更不含狀態、精選與樂觀鎖；`undefined` 送出時會略去。 */
function draftContent(values: Values) {
  return { ...savePayload(values, null), status: undefined, featured: undefined, updatedAt: undefined };
}

const NO_CONTENT = {};
const DRAFT_NOUN = "變更";

function toggle(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id];
}

/**
 * 管理一次文章或案例編輯，手動儲存成功後由畫面決定導頁或預覽。
 * 公開中的文章（`live`）改存成未發布的變更，由 `useDraft` 負責儲存、衝突與發布；其他文章直接儲存，
 * 儲存後或編輯期間公開時接著改用未發布的變更，畫面上的輸入保留。
 */
export function usePostAuthoringSession({ mode, postId, initial, live: initialLive, hasLeftoverDraft = false }: SessionOptions) {
  /** 編輯期間公開的文章會中途改用未發布的變更。 */
  const [live, setLive] = useState(initialLive);
  const [fields, setFields] = useState(() => initialFields(initial));
  const editor = useAuthoringContent(initial.content, initial.allowRawHtml);
  const { content, allowRawHtml } = editor;
  const values = { ...fields, content, allowRawHtml };
  const { title, slug, excerpt, type, status, brandName, brandPublic } = fields;
  const [pendingType, setPendingType] = useState<PostType | null>(null);
  const [publicUrl, setPublicUrl] = useState(
    live ? { slug: live.slug, type: live.type } : initial.status === "PUBLISHED" ? { slug: initial.slug, type: initial.type } : null,
  );
  const [fieldError, setFieldError] = useState<FieldError | null>(null);
  const [validationSummary, setValidationSummary] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [announced, setAnnounced] = useState(0);
  const statusRef = useRef<HTMLDivElement>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const stripConfirmation = useStripSaveConfirmation();
  const brandWarning = useBrandMentionConfirmation();
  const showRichHtmlWarning = useMemo(() => !allowRawHtml && detectStrippedRichHtml(content), [allowRawHtml, content]);

  // 只更新已儲存的快照。回應抵達時，自然會與包含請求期間新編輯的最新內容比較。
  const snapshot = JSON.stringify(values);
  const [saved, setSaved] = useState(() => ({ snapshot, status }));
  const latestSnapshot = useRef(snapshot);
  useEffect(() => { latestSnapshot.current = snapshot; }, [snapshot]);
  const changedDuringSave = useRef(false);
  const draft = useDraft({
    url: `/api/posts/${postId}/draft`,
    noun: DRAFT_NOUN,
    content: live ? draftContent(values) : NO_CONTENT,
    draft: live?.draft ?? null,
    publicRevision: live?.publicRevision ?? 0,
    paused: showRichHtmlWarning ? STRIPPED_WARNING : null,
    onPublicChanged(published, publishedAt) {
      if (!published) return;
      withPublishedAt(values, publishedAt);
      setPublicUrl({ slug: normalizeSlug(slug), type });
      setSavedSlug(slug);
      persistedCaseRef.current = { metrics: fields.metrics, casePeriod: fields.casePeriod.trim() || null, brandName: brandName.trim() || null, brandPublic };
    },
  });
  const dirty = live ? draft.dirty : snapshot !== saved.snapshot;
  const directUnsaved = useUnsavedChanges(!live && dirty);
  const unsaved = live ? draft.unsaved : directUnsaved;
  // 等待發布確認時背景儲存可能已完成，送出前才讀取最新版本時間。
  const expectedUpdatedAtRef = useRef(initial.updatedAt ?? null);
  const persistedCaseRef = useRef(live?.disclosure ?? {
    metrics: fields.metrics, casePeriod: initial.casePeriod ?? null, brandName: initial.brandName ?? null, brandPublic,
  });
  const [autoSave, setAutoSave] = useState<{ candidate: string | null; failures: number }>({ candidate: null, failures: 0 });
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => inFlight.current?.abort(), []);

  function update(change: Partial<typeof fields>) {
    setFields((current) => ({ ...current, ...change }));
  }

  /**
   * 留空的發布時間在公開時由伺服器填入，回傳補上時間的已儲存內容；欄位也顯示這個時間，期間自己填的保留。
   * 沒有補上的話，下次儲存會把時間清空。
   */
  function withPublishedAt(stored: Values, publishedAt: string | null | undefined): Values {
    if (stored.publishedAt || !publishedAt) return stored;
    const filled = formatTaipeiDateTimeInput(new Date(publishedAt));
    setFields((current) => (current.publishedAt ? current : { ...current, publishedAt: filled }));
    return { ...stored, publishedAt: filled };
  }

  function clearFieldError(field: PostField) {
    setFieldError((current) => (current?.field === field ? null : current));
  }

  const [savedSlug, setSavedSlug] = useState(live?.slug ?? (mode === "edit" ? initial.slug : null));
  const validateSlug = (value: string) => savedSlug !== null && normalizeSlug(value) === normalizeSlug(savedSlug)
    ? slugError(value) : newSlugError(value);
  const slugValidationError = validateSlug(slug);
  const manualSlug = useRef(Boolean(initial.slug));
  const latestTitleSlug = useRef({ title, slug });
  const suggestion = useRef<{ abort: () => void; run: () => Promise<void> } | null>(null);
  const waitingForSlug = useRef(false);
  const [slugAdjusted, setSlugAdjusted] = useState(false);
  useEffect(() => () => {
    waitingForSlug.current = false;
    suggestion.current?.abort();
  }, []);

  function setTitleSlug(next: Partial<{ title: string; slug: string }>) {
    latestTitleSlug.current = { ...latestTitleSlug.current, ...next };
    update(next);
  }

  function handleSlugChange(next: string) {
    suggestion.current?.abort();
    manualSlug.current = Boolean(next);
    setSlugAdjusted(false);
    setTitleSlug({ slug: next });
    clearFieldError("slug");
  }

  function handleTitleChange(next: string) {
    suggestion.current?.abort();
    clearFieldError("title");
    if (mode !== "create" || savedSlug !== null || initial.title || manualSlug.current) {
      setTitleSlug({ title: next });
      return;
    }
    const base = slugFromTitle(next);
    setTitleSlug({ title: next, slug: base });
    clearFieldError("slug");
    setSlugAdjusted(false);
    if (!base) return;

    const controller = new AbortController();
    const { signal } = controller;
    async function query() {
      try {
        const response = await fetch("/api/posts/slug-suggestion", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: next }), signal,
        });
        const json = await parseJson<{ slug: string }>(response);
        if (signal.aborted) return;
        if (!isApiSuccess(response, json) || !json.data?.slug) {
          logger.warn("posts.slug_suggestion_failed");
          return;
        }
        setTitleSlug({ slug: json.data.slug });
        setSlugAdjusted(json.data.slug !== base);
      } catch {
        if (!signal.aborted) logger.warn("posts.slug_suggestion_failed");
      }
    }

    // 計時器與手動儲存共用同一個請求。改字時立即釋放等待者，不必等舊回應。
    let request: Promise<void> | undefined;
    let release!: () => void;
    const cancelled = new Promise<void>(resolve => { release = resolve; });
    function run() {
      window.clearTimeout(timer);
      return request ??= Promise.race([query(), cancelled]).finally(() => {
        if (!signal.aborted) suggestion.current = null;
      });
    }
    const timer = window.setTimeout(run, 400);
    suggestion.current = {
      run,
      abort() {
        suggestion.current = null;
        window.clearTimeout(timer);
        controller.abort();
        release();
      },
    };
  }

  function handleTypeChange(next: PostType) {
    if (mode === "edit" && next !== type) setPendingType(next);
    else update({ type: next });
  }

  function validatePublication(candidate = values) {
    // 避免把 sanitize-html 打包進瀏覽器，前端先檢查目前內容，最終以伺服器清理後的結果為準。
    const problems: FieldError[] = publishProblems(candidate, undefined, validateSlug(candidate.slug));
    const invalid = validateBeforeSubmit(candidate, validateSlug(candidate.slug));
    if (invalid && !problems.some(problem => problem.field === invalid.field)) problems.push(invalid);
    setFieldError(problems[0] ?? null);
    setValidationSummary(problems.length ? `發布前請修正：${problems.map(p => p.message).join("；")}` : null);
    return problems[0]?.field;
  }

  function handleStatusChange(next: PostStatus) {
    if (next !== "DRAFT") {
      const invalid = validatePublication();
      if (invalid) return invalid;
    }
    setValidationSummary(null);
    update({ status: next });
  }

  function showError(text: string) {
    setMessage(null);
    setErrorMessage(text);
  }

  /** 改為編輯未發布的變更。`base` 是目前輸入所依據、已儲存在文章上的內容，與它不同的輸入會自動存成變更。 */
  function switchToLive(base: Values, updatedAt: string | null) {
    const publicRevision = updatedAt ? Date.parse(updatedAt) : 0;
    const slug = normalizeSlug(base.slug);
    draft.start(draftContent(base), publicRevision);
    setLive({ slug, type: base.type, publicRevision, draft: null, disclosure: persistedCaseRef.current });
    setPublicUrl({ slug, type: base.type });
    update({ status: "PUBLISHED" });
  }

  async function performSave(kind: "manual" | "auto"): Promise<boolean> {
    if (inFlight.current || waitingForSlug.current) return false;
    let candidate = values;
    if (kind === "manual" && suggestion.current) {
      waitingForSlug.current = true;
      setSaving(true);
      try {
        while (suggestion.current) await suggestion.current.run();
        if (!waitingForSlug.current) return false;
        candidate = { ...values, ...latestTitleSlug.current };
      } finally {
        waitingForSlug.current = false;
        setSaving(false);
      }
    }
    setMessage(null);
    setErrorMessage(null);
    // 公開後殘留的變更會成為這篇的未發布變更，與畫面上的內容不同
    if (kind === "manual" && status !== "DRAFT" && hasLeftoverDraft) {
      showError("公開前請先按「捨棄殘留的變更」，否則公開後的未發布變更會與這裡的內容不一致。目前尚未儲存。");
      return false;
    }
    if (kind === "manual" && status !== "DRAFT") {
      if (validatePublication(candidate)) return false;
    } else {
      const invalid = validateBeforeSubmit(candidate, validateSlug(candidate.slug));
      if (kind === "manual") {
        setFieldError(invalid);
        setValidationSummary(null);
      }
      if (invalid) {
        setMessage(invalid.message);
        return false;
      }
    }

    if (showRichHtmlWarning) {
      // 背景儲存不能彈出確認框，也不能默默剝除格式。
      if (kind === "auto") {
        setAutoSave({ ...autoSave, candidate: snapshot });
        showError(STRIPPED_WARNING);
        return false;
      }
      if (!(await stripConfirmation.ask())) return false;
    }
    if (kind === "manual" && type === "CASE" && status !== "DRAFT") {
      const warning = anonymousCaseWarning(candidate, candidate);
      if (warning && !(await brandWarning.ask(warning))) return false;
    }

    // 使用者選了發布但尚未手動送出時，自動儲存仍只寫入草稿。
    const submitted = kind === "auto" ? { ...candidate, status: saved.status } : candidate;
    const controller = new AbortController();
    inFlight.current = controller;
    setSaving(true);
    try {
      const payload = savePayload(submitted, expectedUpdatedAtRef.current);
      const response = await fetch(mode === "create" ? "/api/posts" : `/api/posts/${postId}`, {
        method: mode === "create" ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const json = await parseJson<{ updatedAt?: string; publishedAt?: string | null; isPublic?: boolean } | null>(response);
      if (controller.signal.aborted) return false;
      if (!isApiSuccess(response, json)) {
        if (!json.success && json.code === POST_PUBLIC_CODE) {
          if (hasLeftoverDraft) {
            // 不能就地接續：變更端點上的是殘留內容，須重新載入才會與畫面一致
            setConflict(true);
            showError("這篇內容在編輯期間已經公開，並留有先前未發布的變更，你的輸入尚未儲存。請先複製需要保留的內容，再重新載入");
            return false;
          }
          switchToLive(withPublishedAt(JSON.parse(saved.snapshot), response.headers.get("x-published-at")), expectedUpdatedAtRef.current);
          if (kind === "manual" && submitted.status === "DRAFT") {
            showError("這篇內容仍在公開中，剛才選的「草稿」沒有套用。你的輸入會存成未發布的變更；要下架請按「改回草稿」。");
          } else setMessage("這篇內容在編輯期間已經公開。你的輸入會存成未發布的變更，按「發布」後訪客才看得到。");
          return false;
        }
        // 圖片已刪除也回傳 409，只有樂觀鎖衝突才停止後續編輯的自動儲存。
        const versionConflict = !json.success && json.code === VERSION_CONFLICT_CODE;
        const field = !json.success && kind === "manual"
          ? (Object.keys(PUBLISH_PROBLEM_CODES) as PublishField[]).find(key => PUBLISH_PROBLEM_CODES[key] === json.code)
          : undefined;
        if (versionConflict) setConflict(true);
        const message = getApiErrorMessage(json, "儲存失敗");
        if (field) {
          setFieldError({ field, message });
          setValidationSummary(`發布前請修正：${message}`);
        }
        return fail(message, response.status, versionConflict || Boolean(field));
      }

      suggestion.current?.abort();
      setSavedSlug(payload.slug);
      if (json.data?.updatedAt) expectedUpdatedAtRef.current = json.data.updatedAt;
      const stored = withPublishedAt(submitted, json.data?.publishedAt);
      setSaved({ snapshot: JSON.stringify(stored), status: stored.status });
      persistedCaseRef.current = {
        metrics: payload.metrics ?? persistedCaseRef.current.metrics,
        casePeriod: payload.casePeriod === undefined ? persistedCaseRef.current.casePeriod : payload.casePeriod,
        brandName: payload.brandName, brandPublic: payload.brandPublic,
      };
      if (payload.status === "PUBLISHED") setPublicUrl((current) => current ?? { slug: payload.slug, type: payload.type });
      changedDuringSave.current = latestSnapshot.current !== JSON.stringify(submitted);
      if (mode === "edit" && json.data?.isPublic) switchToLive(stored, expectedUpdatedAtRef.current);
      setAutoSave({ candidate: kind === "auto" ? snapshot : null, failures: 0 });
      setMessage(kind === "auto" ? `上次自動儲存：${formatTaipeiTime(new Date())}` : "儲存成功");
      if (kind === "manual") setValidationSummary(null);
      return true;
    } catch (error) {
      if (controller.signal.aborted) return false;
      return fail(requestErrorMessage(error, "儲存失敗"));
    } finally {
      inFlight.current = null;
      setSaving(false);
    }

    function fail(text: string, httpStatus?: number, shownElsewhere = false) {
      if (kind === "auto") {
        const failures = autoSave.failures + 1;
        const transient = httpStatus === undefined || httpStatus >= 500;
        const retry = transient && failures < MAX_AUTOSAVE_ATTEMPTS;
        setAutoSave({ candidate: retry ? null : snapshot, failures });
        if (!retry) text += "（自動儲存已暫停，請手動儲存）";
      }
      // 版本衝突與發布錯誤另有提示，避免重複播報。
      if (shownElsewhere) setMessage(text);
      else showError(text);
      return false;
    }
  }

  const runAutoSave = useEffectEvent(() => performSave("auto"));
  const waiting = !live && mode === "edit" && !!postId && dirty && !saving && !conflict && saved.status === "DRAFT"
    && snapshot !== autoSave.candidate && !validateBeforeSubmit(values, slugValidationError);
  // 即使請求在同一次更新內結束，失敗次數變動也會重新排程。
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => void runAutoSave(), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [waiting, snapshot, autoSave.failures]);

  /** 操作後原本的按鈕已不在畫面上時，顯示結果並把焦點移過去。 */
  function announce(text: string) {
    setMessage(text);
    setAnnounced((count) => count + 1);
  }
  useEffect(() => { if (announced) statusRef.current?.focus(); }, [announced]);
  const announceReload = useEffectEvent(() => {
    const notice = takeReloadNotice();
    if (notice) announce(notice);
  });
  // 公開中的文章由 DraftToolbar 先取走。訊息在載入後才填入，螢幕閱讀器才會朗讀
  useEffect(() => {
    const timer = window.setTimeout(announceReload);
    return () => window.clearTimeout(timer);
  }, []);

  /** 會剝除格式時先確認；沒有修改就不建立變更。 */
  async function saveDraft(): Promise<boolean> {
    if (!draft.dirty) return true;
    if (showRichHtmlWarning && !(await stripConfirmation.ask())) return false;
    return (await draft.save()) === true;
  }

  /** 改回草稿：先存下輸入，伺服器把變更併入文章後下架。 */
  async function withdraw() {
    if (!(await saveDraft())) return showError("變更尚未儲存，還沒有改回草稿。請先處理儲存問題再試一次");
    setMessage(null);
    setErrorMessage(null);
    setSaving(true);
    try {
      const response = await fetch(`/api/posts/${postId}/withdraw`, { method: "POST" });
      const json = await parseJson<null>(response);
      if (!isApiSuccess(response, json)) return showError(getApiErrorMessage(json, "改回草稿失敗"));
      if (latestSnapshot.current !== snapshot) {
        return showError("已改回草稿，但剛才輸入的內容還沒有儲存。請先複製需要保留的內容，再重新載入");
      }
      leaveReloadNotice(`已改回草稿，訪客看不到這篇${type === "CASE" ? "案例" : "文章"}`);
      unsaved.reloadDiscardingChanges();
    } catch (error) {
      showError(requestErrorMessage(error, "改回草稿失敗"));
    } finally {
      setSaving(false);
    }
  }

  const publishWarning = live && type === "CASE" ? anonymousCaseWarning(values, values) : null;
  const caseCover = type === "CASE" ? resolveCaseCover(values)?.image ?? "" : null;

  const history = useVersionHistory({
    postId, type, showError, clearError: () => setErrorMessage(null),
    reload: unsaved.reloadDiscardingChanges,
    draftRevision: live ? draft.revision : 0,
    // 以版本資料抵達時伺服器已保存的公開狀態為準。
    hiddenOnRestore: (snapshot) => keepPrivate(snapshot, persistedCaseRef.current).hidden,
  });

  return {
    announce, statusRef,
    live, withdraw, changedDuringSave: () => changedDuringSave.current,
    dirty, saving: saving || (Boolean(live) && draft.busy !== null), message, errorMessage, validationSummary, conflict, unsaved, publicUrl,
    save: () => (live ? saveDraft() : performSave("manual")),
    /** 公開中文章的工具列；其他文章為 null。 */
    draftToolbar: live ? {
      noun: DRAFT_NOUN,
      draft: {
        ...draft,
        save: saveDraft,
        async replaceWithMine() {
          if (!showRichHtmlWarning || await stripConfirmation.ask()) await draft.replaceWithMine();
        },
      },
      validate: () => !validatePublication(),
      publishWarning: publishWarning?.description,
      publishWarningTitle: publishWarning?.title,
    } : null,
    stripDialog: stripConfirmation.dialog,
    brandDialog: brandWarning.dialog,
    history,
    typeChange: {
      pendingType,
      confirm: () => {
        if (pendingType) update({ type: pendingType });
        setPendingType(null);
      },
      cancel: () => setPendingType(null),
    },
    authoring: {
      title, slug, excerpt, content, allowRawHtml, showRichHtmlWarning, fieldError,
      onTitleChange: handleTitleChange,
      onSlugChange: handleSlugChange, slugAdjusted, slugValidationError,
      onExcerptChange(next: string) { update({ excerpt: next }); clearFieldError("excerpt"); },
      onContentChange(next: string) { editor.setContent(next); clearFieldError("content"); },
      authoringMode: editor.authoringMode,
      onModeChange: editor.switchMode,
      pendingSwitchTarget: editor.pendingSwitchTarget,
      onConfirmPendingSwitch: editor.confirmPendingSwitch,
      onCancelPendingSwitch: editor.cancelPendingSwitch,
      showRawHtmlToc: fields.showRawHtmlToc,
      onShowRawHtmlTocChange: (showRawHtmlToc: boolean) => update({ showRawHtmlToc }),
    },
    caseFields: {
      title, excerpt, brandName, brandPublic,
      industryId: fields.industryId,
      onIndustryChange(industryId: string) { update({ industryId }); clearFieldError("industry"); },
      industryError: fieldError?.field === "industry" ? fieldError.message : undefined,
      unreadableMetrics: fields.unreadableMetrics,
      onDiscardUnreadable: () => update({ unreadableMetrics: 0 }),
      metrics: fields.metrics,
      onMetricsChange: (metrics: Values["metrics"]) => { update({ metrics }); clearFieldError("metrics"); },
      casePeriod: fields.casePeriod,
      onCasePeriodChange(casePeriod: string) { update({ casePeriod }); clearFieldError("casePeriod"); },
      previewCover: caseCover ?? "",
      caseCoverImage: fields.caseCoverImage,
      onCaseCoverChange: (caseCoverImage: string) => update({ caseCoverImage }),
      caseCoverImageAlt: fields.caseCoverImageAlt,
      onCaseCoverAltChange: (caseCoverImageAlt: string) => update({ caseCoverImageAlt }),
      onCoverError: showError,
      onBrandNameChange: (brandName: string) => update({ brandName }),
      onBrandPublicChange: (brandPublic: boolean) => update({ brandPublic }),
    },
    settings: {
      type, status,
      onTypeChange: handleTypeChange,
      onStatusChange: handleStatusChange,
      publishedAt: fields.publishedAt,
      onPublishedAtChange(publishedAt: string) { update({ publishedAt }); clearFieldError("publishedAt"); },
      publishedAtError: fieldError?.field === "publishedAt" ? fieldError.message : undefined,
      coverImage: fields.coverImage,
      sharingCover: caseCover ?? fields.coverImage,
      onCoverChange: (coverImage: string) => update({ coverImage }),
      onCoverError: showError,
      coverImageAlt: fields.coverImageAlt,
      onCoverImageAltChange: (coverImageAlt: string) => update({ coverImageAlt }),
      readingTime: fields.readingTime,
      onReadingTimeChange: (readingTime: string) => update({ readingTime }),
      featured: fields.featured,
      onFeaturedChange: (featured: boolean) => update({ featured }),
      categoryIds: fields.categoryIds,
      onCategoryToggle: (id: string) => setFields((prev) => ({ ...prev, categoryIds: toggle(prev.categoryIds, id) })),
      tagIds: fields.tagIds,
      onTagToggle: (id: string) => setFields((prev) => ({ ...prev, tagIds: toggle(prev.tagIds, id) })),
      seoTitle: fields.seoTitle,
      onSeoTitleChange: (seoTitle: string) => update({ seoTitle }),
      seoDescription: fields.seoDescription,
      onSeoDescriptionChange: (seoDescription: string) => update({ seoDescription }),
      ogImage: fields.ogImage,
      onOgImageChange: (ogImage: string) => update({ ogImage }),
    },
  };
}

type VersionSummary = { id: string; title: string; editorName: string; createdAt: string };
type VersionDetail = VersionSummary & {
  excerpt: string;
  content: string;
  snapshot?: PostVersionSnapshot | null;
  allowRawHtml: boolean;
  showRawHtmlToc: boolean;
};

async function loadVersion(postId: string, versionId: string) {
  const response = await fetch(`/api/posts/${postId}/versions/${versionId}`);
  const json = await parseJson<VersionDetail>(response);
  if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "版本詳情載入失敗"));
  return json.data;
}

function useVersionHistory({ postId, type, showError, clearError, reload, draftRevision, hiddenOnRestore }: {
  postId?: string;
  type: PostType;
  showError: (message: string) => void;
  clearError: () => void;
  reload: () => void;
  /** 還原會取代的未發布變更；沒有時為 0。 */
  draftRevision: number;
  hiddenOnRestore: (snapshot: Partial<PostVersionSnapshot>) => string[];
}) {
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionDetail, setVersionDetail] = useState<VersionDetail | null>(null);
  const [versionDetailLoading, setVersionDetailLoading] = useState<string | null>(null);
  const [pendingRestoreVersion, setPendingRestoreVersion] = useState<{ id: string; title: string; hidden: string[] } | null>(null);
  const [restoring, setRestoring] = useState(false);
  // 還原後需要讀過才重新載入的事項
  const [restoreNotes, setRestoreNotes] = useState<{ skipped: string[]; warnings: string[] } | null>(null);

  async function toggleVersions() {
    if (versions !== null) {
      setVersions(null);
      return;
    }
    if (!postId) return;
    setVersionsLoading(true);
    clearError();
    try {
      const response = await fetch(`/api/posts/${postId}/versions`);
      const json = await parseJson<VersionSummary[]>(response);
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
    clearError();
    try {
      setVersionDetail(await loadVersion(postId, versionId));
    } catch (error) {
      showError(requestErrorMessage(error, "版本詳情載入失敗"));
    } finally {
      setVersionDetailLoading(null);
    }
  }

  /** 開啟還原確認；案例另列出還原後會改為不公開的項目。 */
  async function askRestore({ id, title }: { id: string; title: string }) {
    let hidden: string[] = [];
    clearError();
    if (type === "CASE" && postId) {
      try {
        const version = await loadVersion(postId, id);
        hidden = hiddenOnRestore(version.snapshot ?? {});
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
    clearError();
    try {
      const response = await fetch(`/api/posts/${postId}/versions/${pendingRestoreVersion.id}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draftRevision }),
      });
      const json = await parseJson<{ skippedCategories?: string[]; skippedTags?: string[]; warnings?: string[] }>(response);
      if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "版本還原失敗"));
      const skipped = [...(json.data?.skippedCategories ?? []), ...(json.data?.skippedTags ?? [])];
      const warnings = json.data?.warnings ?? [];
      if (skipped.length === 0 && warnings.length === 0) return reload();
      setPendingRestoreVersion(null);
      setRestoreNotes({ skipped, warnings });
    } catch (error) {
      showError(requestErrorMessage(error, "版本還原失敗"));
      setRestoring(false);
      setPendingRestoreVersion(null);
    }
  }

  return {
    versions, versionsLoading, toggleVersions,
    versionDetail, versionDetailLoading, viewVersion,
    pendingRestoreVersion, restoring, restoreNotes, askRestore, restoreVersion,
    cancelRestore: () => setPendingRestoreVersion(null),
  };
}
