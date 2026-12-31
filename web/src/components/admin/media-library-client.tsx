"use client";

import { cn } from "@/lib/utils";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { Pagination } from "@/components/pagination";
import { MediaMetadataForm, type MediaMetadata } from "@/components/admin/media-metadata-form";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";
import { MEDIA_FILTER_TYPES } from "@/modules/media/presentation/media-filters";
import type { MediaReference } from "@/modules/media/application/ports";
import { requestErrorMessage } from "@/lib/api-client";
import { describeUploadFailures, uploadBatch } from "@/lib/media/upload-batch";
import { loadCropTarget, needsCrop, uploadCroppedImage, type CropTarget } from "@/lib/media/upload-image";
import { ImageCropperModal } from "@/components/admin/image-cropper-modal";
import { isRecroppable } from "@/lib/media/file-type";
import { formatTaipeiDateTime } from "@/lib/format";

type Upload = {
  id: string; originalName: string; mimeType: string; size: number; createdAt: string; src: string;
  altText?: string | null; caption?: string | null;
};
type Props = {
  initialUploads: Upload[];
  filters: { search: string; type: string; deleted?: boolean; missingAlt?: boolean };
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

const FIXED_PAGE_EDITORS = [
  { key: "collaboration", href: "/admin/collaboration", label: "編輯合作邀約" },
  { key: "services", href: "/admin/services", label: "編輯服務項目" },
] as const;

/** 引用這個檔案的固定頁面的編輯連結。 */
function FixedPageLinks({ references }: { references: MediaReference[] }) {
  return FIXED_PAGE_EDITORS
    .filter(({ key }) => references.some((item) => item.resourceType === "site-page" && item.resourceId === key))
    .map(({ key, href, label }) => <Link key={key} className="mr-3 underline" href={href}>{label}</Link>);
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 管理媒體的 URL 篩選、上傳、詳情、複製與安全刪除互動。 */
export function MediaLibraryClient({ initialUploads, filters, pagination }: Props) {
  const router = useRouter();
  const [uploads, setUploads] = useState(initialUploads);
  // initialUploads 由 Server Component 提供；上傳後 router.refresh() 或分頁 Link 導航都會帶入新的 props 參考，
  // 但 useState 僅初始化一次。以「render 期間比對前次 props」的官方模式同步，避免顯示過期或上一頁的媒體清單。
  const [prevInitialUploads, setPrevInitialUploads] = useState(initialUploads);
  if (initialUploads !== prevInitialUploads) {
    setPrevInitialUploads(initialUploads);
    setUploads(initialUploads);
  }
  const [deleting, setDeleting] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(null);
  const uploading = uploadProgress !== null;
  const [cropTarget, setCropTarget] = useState<(CropTarget & { name?: string }) | null>(null);
  const [cropError, setCropError] = useState<string | null>(null);
  const [loadingSourceId, setLoadingSourceId] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Upload | null>(null);
  const [manualReviewRefs, setManualReviewRefs] = useState<MediaReference[]>([]);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string; blocking?: MediaReference[]; homepage?: boolean; retryFiles?: File[] } | null>(null);
  const [deleteTrigger, setDeleteTrigger] = useState<HTMLElement | null>(null);
  // 尚未儲存的替代文字與說明，依媒體分開保存
  const [drafts, setDrafts] = useState<Record<string, MediaMetadata>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const unsaved = useUnsavedChanges(uploading || Object.keys(drafts).length > 0);

  async function saveMetadata(upload: Upload, metadata: MediaMetadata) {
    setSavingId(upload.id);
    setFeedback(null);
    try {
      const response = await fetch(`/api/uploads/${upload.id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(metadata),
      });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "儲存失敗");
      setUploads((current) => current.map((item) => item.id === upload.id ? { ...item, ...metadata } : item));
      setDrafts((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== upload.id)));
      setFeedback({ tone: "success", message: `已儲存「${upload.originalName}」。` });
      router.refresh();
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "儲存失敗") });
    } finally {
      setSavingId(null);
    }
  }

  function metadataForm(upload: Upload) {
    if (filters.deleted || !upload.mimeType.startsWith("image/")) return null;
    const value = drafts[upload.id] ?? { altText: upload.altText ?? "", caption: upload.caption ?? "" };
    return (
      <MediaMetadataForm value={value} saving={savingId === upload.id}
        onChange={(next) => setDrafts((current) => ({ ...current, [upload.id]: next }))}
        onSave={() => saveMetadata(upload, value)} />
    );
  }

  const uploadFiles = async (files: File[]) => {
    setFeedback(null);
    const failures = await uploadBatch(files, (current) => setUploadProgress({ current, total: files.length }));
    setUploadProgress(null);
    const uploaded = files.length - failures.length;
    if (uploaded > 0) router.refresh();
    if (failures.length === 0) {
      setFeedback({ tone: "success", message: files.length === 1 ? `已上傳「${files[0].name}」。` : `已上傳 ${uploaded} 個檔案。` });
      return;
    }
    const summary = files.length > 1 ? `已上傳 ${uploaded} 個檔案，${failures.length} 個失敗。\n` : "";
    setFeedback({ tone: "error", message: summary + describeUploadFailures(failures), retryFiles: failures.map((item) => item.file) });
  };

  function selectFiles(files: File[]) {
    const [file] = files;
    if (files.length > 1 || !file.type.startsWith("image/") || !needsCrop(file)) return void uploadFiles(files);
    setFeedback(null);
    setCropTarget({ file });
  }

  /** 讀取原圖重新裁切；結果存為新圖片，已使用原圖片的位置不變。 */
  async function recrop(upload: Upload) {
    setFeedback(null);
    setLoadingSourceId(upload.id);
    try {
      setCropTarget({ ...await loadCropTarget(upload.id), name: upload.originalName });
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "無法讀取原圖") });
    } finally {
      setLoadingSourceId(null);
    }
  }

  function closeCrop() {
    setCropTarget(null);
    setCropError(null);
  }

  async function saveCrop(image: Blob, target: CropTarget & { name?: string }) {
    setCropError(null);
    try {
      await uploadCroppedImage(image, target);
      closeCrop();
      setFeedback({ tone: "success", message: target.name
        ? `已將「${target.name}」的新裁切存為另一張圖片，已使用原圖片的位置不變。`
        : `已上傳「${target.file.name}」。` });
      router.refresh();
    } catch (error) {
      setCropError(requestErrorMessage(error, "上傳失敗"));
    }
  }

  const handleDelete = async (upload: Upload) => {
    setDeleteTrigger(document.activeElement as HTMLElement | null);
    setDeleting(upload.id);
    setFeedback(null);
    try {
      const response = await fetch(`/api/uploads/${upload.id}`, { method: "GET" });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "無法取得刪除影響");
      const references = json.data.references as MediaReference[];
      // 依確定性分級：高確定性 exact 引用（如作用中封面）維持硬阻擋；
      // 低確定性 manual-review 候選（Raw HTML 子字串命中）放行進確認對話框，供管理者審閱後覆寫刪除。
      const blocking = references.filter((item) => item.certainty === "exact");
      if (blocking.length > 0) {
        setFeedback({
          tone: "error",
          homepage: blocking.some(item => item.field !== "placements" && (item.resourceType === "site-appearance"
            || (item.resourceType === "page-draft" && item.resourceId === "homepage"))),
          blocking,
          message: `無法刪除，檔案仍被引用：${blocking.map((item) => item.label).join("、")}`,
        });
        return;
      }
      setManualReviewRefs(references.filter((item) => item.certainty === "manual-review"));
      setPendingDelete(upload);
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "無法取得刪除影響") });
    } finally {
      setDeleting(null);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(pendingDelete.id);
    try {
      const response = await fetch(`/api/uploads/${pendingDelete.id}`, { method: "DELETE" });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "刪除失敗");
      setUploads((current) => current.filter((item) => item.id !== pendingDelete.id));
      setFeedback({ tone: "success", message: `已刪除「${pendingDelete.originalName}」。` });
      setPendingDelete(null);
      router.refresh();
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "刪除失敗") });
      setPendingDelete(null);
    } finally {
      setDeleting(null);
    }
  };

  /** 復原後原網址可再次開啟；清單由伺服器重新提供。 */
  async function restore(upload: Upload) {
    setFeedback(null);
    try {
      const response = await fetch(`/api/uploads/${upload.id}`, { method: "PATCH" });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "復原失敗");
      setUploads((current) => current.filter((item) => item.id !== upload.id));
      setFeedback({ tone: "success", message: `已復原「${upload.originalName}」，原網址可再次開啟。` });
      router.refresh();
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "復原失敗") });
    }
  }

  /** 複製媒體連結；瀏覽器拒絕存取剪貼簿時說明替代做法。 */
  async function copyLink(upload: Upload) {
    try {
      await navigator.clipboard.writeText(upload.src);
      setFeedback({ tone: "success", message: `已複製「${upload.originalName}」的連結。` });
    } catch {
      setFeedback({ tone: "error", message: "無法複製連結，請展開詳情後手動複製網址。" });
    }
  }

  const queryParams = { ...(filters.search ? { q: filters.search } : {}), ...(filters.type ? { type: filters.type } : {}), ...(filters.deleted ? { deleted: "true" } : {}), ...(filters.missingAlt ? { missingAlt: "true" } : {}), pageSize: String(pagination.pageSize) };

  return (
    <div className="space-y-6">
      <AdminPageHeader title="媒體庫" actions={
        <label className={cn(buttonStyles({ variant: "primary" }), "focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-purple")}>
          {uploadProgress ? (uploadProgress.total > 1 ? `上傳中 ${uploadProgress.current}/${uploadProgress.total}…` : "上傳中…") : "上傳媒體"}
          <input
            type="file"
            multiple
            aria-label="上傳媒體檔案"
            className="sr-only"
            disabled={uploading || loadingSourceId !== null}
            onChange={(event) => {
              // 清空 value 會一併清空 FileList，先複製
              const files = Array.from(event.target.files ?? []);
              if (files.length > 0) selectFiles(files);
              event.target.value = "";
            }}
          />
        </label>
      } />

      <form method="get" className="flex flex-wrap items-end gap-3 admin-card p-4" aria-label="媒體篩選">
        {/* key：清除篩選後讓欄位回到網址上的值；「清除」連結不重新掛載，焦點不遺失 */}
        <div key={JSON.stringify(filters)} className="contents">
        <label className="grid gap-1 text-sm font-semibold text-primary">搜尋媒體檔案<input name="q" type="search" defaultValue={filters.search} placeholder="輸入檔案名稱或替代文字" className="admin-input" /></label>
        <label className="grid gap-1 text-sm font-semibold text-primary">媒體類型<select name="type" defaultValue={filters.type} className="admin-input"><option value="">所有類型</option>{MEDIA_FILTER_TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        <label className="flex min-h-11 items-center gap-2 text-sm text-primary"><input type="checkbox" name="missingAlt" value="true" defaultChecked={filters.missingAlt} />只看沒有替代文字的圖片</label>
        </div>
        {filters.deleted ? <input type="hidden" name="deleted" value="true" /> : null}
        <input type="hidden" name="pageSize" value={pagination.pageSize} />
        <Button type="submit">套用</Button>
        <Link href={filters.deleted ? "/admin/media?deleted=true" : "/admin/media"} className={buttonStyles({ variant: "ghost" })}>清除</Link>
        <Link href={filters.deleted ? "/admin/media" : "/admin/media?deleted=true"} className={buttonStyles({ variant: "secondary" })}>{filters.deleted ? "返回媒體庫" : "已刪除的媒體"}</Link>
      </form>

      {feedback ? <AdminFeedback tone={feedback.tone} message={feedback.message}
        onRetry={feedback.retryFiles && (() => void uploadFiles(feedback.retryFiles!))} retryLabel="重試失敗的檔案" retryDisabled={uploading} /> : null}
      {feedback?.homepage && <Link className="underline" href="/admin/appearance">編輯首頁區塊</Link>}
      {feedback?.blocking?.some((item) => item.field === "placements") && (
        <Link className="underline" href="/admin/appearance?tab=images">編輯版面圖片</Link>
      )}
      {feedback?.blocking && <FixedPageLinks references={feedback.blocking} />}
      <p className="text-sm text-base-300">共 {pagination.total} 個{filters.deleted ? "已刪除的" : ""}檔案{filters.deleted ? "。原檔仍保留，復原後原網址可再次開啟。" : ""}</p>
      {uploads.length === 0 ? (
        <div className="flex h-64 items-center justify-center text-base-300">{filters.search || filters.type || filters.missingAlt ? "找不到符合的檔案" : filters.deleted ? "沒有已刪除的檔案" : "目前沒有上傳的檔案"}</div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {uploads.map((upload) => (
            <article key={upload.id} className="overflow-hidden admin-card">
              <div className="aspect-square bg-base-100">{!filters.deleted && upload.mimeType.startsWith("image/") ? <Image src={upload.src} alt={upload.originalName} width={200} height={200} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-4xl text-base-300">📄</div>}</div>
              <div className="p-3"><div className="truncate text-sm font-medium text-primary" title={upload.originalName}>{upload.originalName}</div><div className="mt-1 text-xs text-base-300">{formatSize(upload.size)}</div></div>
              <div role="group" aria-label={`${upload.originalName} 操作`} className="flex flex-wrap gap-2 border-t border-line p-3">
                <Button size="sm" variant="outline" aria-label="查看詳情" onClick={() => setDetailsId(detailsId === upload.id ? null : upload.id)}>詳情</Button>
                {filters.deleted ? <Button size="sm" variant="secondary" aria-label={`復原 ${upload.originalName}`} onClick={() => restore(upload)}>復原</Button> : <>
                <Button size="sm" variant="secondary" aria-label="複製連結" onClick={() => copyLink(upload)}>複製連結</Button>
                {isRecroppable(upload.mimeType) && (
                  // 讀取中的按鈕不停用（重複點擊由 Button 忽略），視窗關閉後焦點才能回到這裡
                  <Button size="sm" variant="secondary" aria-label={`重新裁切 ${upload.originalName}`} disabled={loadingSourceId !== null && loadingSourceId !== upload.id}
                    onClick={() => recrop(upload)}>{loadingSourceId === upload.id ? "讀取中…" : "重新裁切"}</Button>
                )}
                <Button size="sm" variant="danger" aria-label={`刪除 ${upload.originalName}`} disabled={deleting === upload.id} onClick={() => handleDelete(upload)}>{deleting === upload.id ? "刪除中…" : "刪除"}</Button>
                </>}
              </div>
              {detailsId === upload.id ? <section role="region" aria-label={`${upload.originalName} 詳情`} className="space-y-1 border-t border-line p-3 text-xs text-base-300"><p>MIME：{upload.mimeType}</p><p>大小：{formatSize(upload.size)}</p><p>上傳時間：{formatTaipeiDateTime(new Date(upload.createdAt))}</p><p className="break-all">網址：{upload.src}</p>{metadataForm(upload)}</section> : null}
            </article>
          ))}
        </div>
      )}
      <Pagination currentPage={pagination.page} totalPages={pagination.totalPages} baseUrl="/admin/media" queryParams={queryParams} />
      <ConfirmationDialog
        open={Boolean(pendingDelete)}
        title="確認刪除媒體"
        description={pendingDelete && (
          <>
            確定刪除「{pendingDelete.originalName}」？刪除後網址無法開啟，可在「已刪除的媒體」復原。已檢查結構化欄位、文章內文與 Raw HTML 引用候選。
            {manualReviewRefs.length > 0 && `以下候選需人工確認：${manualReviewRefs.map((item) => item.label).join("、")}`}
            <FixedPageLinks references={manualReviewRefs} />
          </>
        )}
        confirmLabel="確認刪除"
        pending={Boolean(deleting)}
        returnFocus={deleteTrigger}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
      <ImageCropperModal file={cropTarget?.file ?? null} defaultRatio="original" frame="auto" error={cropError} onCancel={closeCrop}
        onConfirm={(image) => cropTarget ? saveCrop(image, cropTarget) : undefined}
        onSkip={cropTarget && !cropTarget.uploadId ? async () => {
          await uploadFiles([cropTarget.file]);
          closeCrop();
        } : undefined} />
      {unsaved.dialog}
    </div>
  );
}
