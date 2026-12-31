"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";
import { isSiteImage } from "@/lib/frontend/site-identity";
import { needsCrop, uploadCroppedImage, uploadImageBlob } from "@/lib/media/upload-image";
import type { UploadListItemDto } from "@/modules/media/presentation/dto";
import { ConfirmationDialog } from "./confirmation-dialog";
import { gifSizeWarning } from "./gif-size-warning";
import { AdminDialog } from "./admin-dialog";
import { cropSettings, imagePurposes, recommendedSize, sizeWarning, type ImagePurpose } from "@/lib/media/image-purposes";
import { ImageCropperModal } from "./image-cropper-modal";
import { useCanUpload } from "./upload-permission";

export type PickedImage = { src: string; alt: string };

type Props = {
  /** 欄位名稱，用於按鈕與對話框標題。 */
  label?: string;
  purpose: ImagePurpose;
  onSelect: (image: PickedImage) => void;
  disabled?: boolean;
  /** 呼叫端已說明建議尺寸，且同一列還有其他按鈕時使用。 */
  compact?: boolean;
};

/** 所有後台圖片欄位共用的媒體選擇器；沒有 uploads:write 時不顯示。 */
export function MediaPicker({ purpose, label = imagePurposes[purpose].name, onSelect, disabled, compact }: Props) {
  const canUpload = useCanUpload();
  const [open, setOpen] = useState(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open || !returnFocusRef.current) return;
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    // 上傳完成時選擇器與裁切視窗一起卸載，選擇器還原焦點時裁切視窗仍擋住頁面；等兩者都關閉後再返回
    if (document.activeElement === document.body) target.focus();
  }, [open]);

  if (!canUpload) return null;

  return (
    <>
      <Button type="button" variant="secondary" size={compact ? "sm" : undefined} aria-haspopup="dialog"
        aria-label={compact ? `從媒體庫選擇：${label}` : `從媒體庫選擇${label}`} disabled={disabled}
        onClick={(event) => {
          // Safari 點擊按鈕不會取得焦點，關閉後才有地方可以返回
          event.currentTarget.focus();
          returnFocusRef.current = event.currentTarget;
          setOpen(true);
        }}>
        從媒體庫選擇
      </Button>
      {!compact && (
        <span className="text-xs text-base-300">
          {recommendedSize(purpose)}
          {imagePurposes[purpose].frame === "square" && "（1:1），其他比例會完整顯示，並以底色補滿空白處。"}
          {purpose === "content" && "（不限比例）"}
        </span>
      )}
      {open && (
        <PickerDialog title={`選擇${label}`} purpose={purpose} onClose={() => setOpen(false)}
          onSelect={(image) => {
            onSelect(image);
            setOpen(false);
          }} />
      )}
    </>
  );
}

type Library = { items: UploadListItemDto[]; page: number; totalPages: number };

async function requestData<T>(url: string, fallback: string, signal: AbortSignal): Promise<{ data: T } | { status: number; message: string }> {
  try {
    const response = await fetch(url, { cache: "no-store", signal });
    const json = await parseApiResponse<T>(response);
    return isApiSuccess(response, json) ? { data: json.data } : { status: response.status, message: getApiErrorMessage(json, fallback) };
  } catch (error) {
    if (!signal.aborted) console.warn(fallback, error);
    return { status: 0, message: fallback };
  }
}

/** 每次開啟都重新掛載，搜尋條件與清單不沿用上一次。 */
function PickerDialog({ title, purpose, onClose, onSelect }: {
  title: string;
  purpose: ImagePurpose;
  onClose: () => void;
  onSelect: (image: PickedImage) => void;
}) {
  const [warnings, setWarnings] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [request, setRequest] = useState({ query: "", page: 1 });
  const [library, setLibrary] = useState<Library>();
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [smallGif, setSmallGif] = useState<{ file: File; warning: string }>();
  const [cropFile, setCropFile] = useState<File | null>(null);
  // 對話框關閉後，仍在路上的回應不可寫入欄位
  const closed = useRef(new AbortController());

  useEffect(() => {
    const controller = new AbortController();
    closed.current = controller;
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ type: "image/", pageSize: "12", page: String(request.page) });
    if (request.query) params.set("q", request.query);
    void requestData<Library>(`/api/uploads?${params}`, "無法讀取媒體庫", controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if ("data" in result) setLibrary(result.data);
      else setLoadError(result.message);
    });
    return () => controller.abort();
  }, [request]);

  function load(next: { query: string; page: number }) {
    setLibrary(undefined);
    setLoadError("");
    setRequest(next);
  }

  function search() {
    setError("");
    load({ query: query.trim(), page: 1 });
  }

  /** 寫入欄位前確認圖片仍存在，並取得最新的替代文字。 */
  async function choose(item: UploadListItemDto) {
    const { signal } = closed.current;
    setBusy(true);
    setError("");
    const url = `/api/uploads/${item.id}?view=metadata`;
    const result = await requestData<{ upload: { altText: string | null } }>(url, "無法選用圖片", signal);
    if (signal.aborted) return;
    setBusy(false);
    if ("data" in result) return onSelect({ src: item.src, alt: result.data.upload.altText ?? "" });
    if (result.status !== 404) return setError(result.message);
    setError("這張圖片已被刪除，請重新選圖。");
    load({ ...request });
  }

  async function chooseFile(file: File) {
    if (!file.type.startsWith("image/")) return setError("請選擇圖片檔案");
    setError("");
    if (needsCrop(file)) return setCropFile(file);
    // GIF 略過裁切，讀不到尺寸時仍可直接上傳原檔。
    const { signal } = closed.current;
    setBusy(true);
    const warning = await gifSizeWarning(file, purpose);
    if (signal.aborted) return;
    if (warning) {
      setBusy(false);
      setSmallGif({ file, warning });
      return;
    }
    await upload(() => uploadImageBlob(file, file.name));
  }

  async function upload(send: () => Promise<{ src: string }>) {
    const { signal } = closed.current;
    setBusy(true);
    setError("");
    try {
      const { src } = await send();
      if (!signal.aborted) onSelect({ src, alt: "" });
    } catch (cause) {
      if (signal.aborted) return;
      setError(requestErrorMessage(cause, "上傳失敗"));
      setBusy(false);
    }
  }

  return (
    <>
    <AdminDialog open size="medium" title={title} onClose={onClose}
      actions={<Button type="button" variant="ghost" onClick={onClose}>取消</Button>}>
      <div className="space-y-4 overflow-y-auto p-4 text-sm">
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 font-semibold">
            搜尋圖片
            <input type="search" className="admin-input" placeholder="檔案名稱或替代文字" value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if ((event.key !== "Enter" && event.key !== "Escape") || event.nativeEvent.isComposing) return;
                // 選擇器位於外層欄位之中，Enter 不可送出或觸發外層表單
                event.preventDefault();
                event.stopPropagation();
                // 有內容的搜尋欄會先吃掉 Esc 只清空文字，這裡直接關閉
                if (event.key === "Escape") onClose();
                else search();
              }} />
          </label>
          <Button type="button" variant="secondary" onClick={search}>搜尋</Button>
          <label className="grid gap-1 font-semibold">
            上傳新圖片
            <input type="file" accept="image/*" disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void chooseFile(file);
              }} />
          </label>
        </div>

        {error && !cropFile && <p role="alert" className="text-danger">{error}</p>}
        {loadError ? (
          <div className="space-y-2">
            <p role="alert" className="text-danger">{loadError}</p>
            <Button type="button" variant="secondary" onClick={() => load({ ...request })}>重試</Button>
          </div>
        ) : !library ? (
          <p role="status">載入中…</p>
        ) : !library.items.length ? (
          <p>{request.query ? "找不到符合的圖片" : "媒體庫尚無圖片"}</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {library.items.map((item) => (
                <button type="button" key={item.id} disabled={busy}
                  aria-label={item.originalName} aria-describedby={warnings[item.id] ? `size-${item.id}` : undefined}
                  className="overflow-hidden rounded-lg border border-line p-2 text-left" onClick={() => choose(item)}>
                  {isSiteImage(item.src) && (
                    <Image unoptimized src={item.src} alt="" width={160} height={90} className="aspect-video w-full object-cover"
                      onLoad={({ currentTarget }) => {
                        const warning = sizeWarning(purpose, { width: currentTarget.naturalWidth, height: currentTarget.naturalHeight });
                        if (warning) setWarnings(previous => ({ ...previous, [item.id]: warning }));
                      }} />
                  )}
                  <span className="block truncate">{item.originalName}</span>
                  {warnings[item.id] && <span id={`size-${item.id}`} className="block text-xs">{warnings[item.id]}</span>}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              {library.page > 1 && (
                <Button type="button" variant="secondary" onClick={() => load({ ...request, page: library.page - 1 })}>上一頁</Button>
              )}
              {library.page < library.totalPages && (
                <Button type="button" variant="secondary" onClick={() => load({ ...request, page: library.page + 1 })}>下一頁</Button>
              )}
            </div>
          </>
        )}
      </div>
    </AdminDialog>
    {smallGif && <ConfirmationDialog open title="仍要上傳這張圖片嗎？" description={smallGif.warning}
      confirmLabel="繼續上傳" onCancel={() => setSmallGif(undefined)}
      onConfirm={() => {
        const { file } = smallGif;
        setSmallGif(undefined);
        void upload(() => uploadImageBlob(file, file.name));
      }} />}
    <ImageCropperModal file={cropFile} {...cropSettings(purpose)} error={error}
      onCancel={() => {
        setCropFile(null);
        setError("");
      }}
      onConfirm={(image) => cropFile ? upload(() => uploadCroppedImage(image, { file: cropFile })) : undefined} />
    </>
  );
}
