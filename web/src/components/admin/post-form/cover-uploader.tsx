"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ConfirmationDialog } from "../confirmation-dialog";
import { Button } from "@/components/ui/button";
import { ImageCropperModal } from "@/components/admin/image-cropper-modal";
import { gifSizeWarning } from "../gif-size-warning";
import { Field } from "./field";
import { getImageDimensions } from "./utils";
import { MediaPicker, type PickedImage } from "../media-picker";
import { requestErrorMessage } from "@/lib/api-client";
import { loadCropTarget, needsCrop, uploadCroppedImage, uploadIdFromSrc, uploadImageBlob, type CropTarget } from "@/lib/media/upload-image";
import { useCanUpload } from "../upload-permission";
import { cropSettings, imagePurposes, sizeWarning, type ImagePurpose } from "@/lib/media/image-purposes";

type CoverUploaderProps = {
  purpose: ImagePurpose;
  coverImage: string;
  /** sameImage 只有重新裁切目前顯示的圖時為 true；呼叫端據此保留替代文字。 */
  onCoverChange: (url: string, change?: { sameImage: boolean }) => void;
  onError: (message: string) => void;
  /** 網址不可直接載入時設為 false：不顯示預覽圖，仍可移除。 */
  showPreview?: boolean;
  /** 同一頁有多個封面欄位時用來區分的名稱。 */
  label?: string;
  /** 媒體選擇器顯示的欄位名稱。 */
  pickerLabel?: string;
  /** 欄位另有替代文字時使用；未提供時只帶入網址。 */
  onPick?: (image: PickedImage) => void;
  /**
   * 呼叫端已標示名稱與建議尺寸時使用：按鈕只寫動作（名稱放在 aria-label），
   * 沒有圖片時不列重新裁切與移除。
   */
  compact?: boolean;
  /** 接在按鈕列後面的動作。 */
  actions?: React.ReactNode;
  /** 預覽圖的高度。只套在預覽圖上；用外層後代選擇器會連裁切視窗與媒體庫的圖一起壓扁。 */
  previewHeight?: "h-48" | "h-24";
};

export function CoverUploader({
  purpose, coverImage, onCoverChange, onError, showPreview = true, label, pickerLabel = label, onPick, compact, actions, previewHeight = "h-48",
}: CoverUploaderProps) {
  const canUpload = useCanUpload();
  const circle = imagePurposes[purpose].frame === "circle";
  const imageLabel = label ?? (circle ? imagePurposes[purpose].name : undefined);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  // 開啟裁切流程的按鈕讀檔時會停用，流程結束後焦點要回到該按鈕
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [cropError, setCropError] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [loadingSource, setLoadingSource] = useState(false);
  const [cropTarget, setCropTarget] = useState<CropTarget | null>(null);
  const [cropUploading, setCropUploading] = useState(false);
  const busy = uploadingCover || cropUploading || loadingSource;
  const uploadId = uploadIdFromSrc(coverImage);
  const recropNoteId = useId();
  const showRecropNote = canUpload && !!coverImage && !uploadId;

  const [smallCover, setSmallCover] = useState<{ file: File; warning: string } | null>(null);
  const confirmCrop = smallCover && needsCrop(smallCover.file);

  useEffect(() => {
    if (!returnFocusRef.current || busy || cropTarget || smallCover) return;
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    // 讀檔時按鈕停用，瀏覽器焦點已落到 body，視窗無法自行還原
    if (document.activeElement === document.body) target.focus();
  }, [busy, cropTarget, smallCover]);

  function startCrop(target: CropTarget) {
    setCropError(null);
    setCropTarget(target);
  }

  async function recrop(id: string, button: HTMLElement) {
    returnFocusRef.current = button;
    setLoadingSource(true);
    try {
      startCrop(await loadCropTarget(id));
    } catch (error: unknown) {
      onError(requestErrorMessage(error, "無法讀取原圖"));
    } finally {
      setLoadingSource(false);
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    returnFocusRef.current = actionsRef.current?.querySelector("button") ?? null;
    void processFile(file);
  }

  async function processFile(file: File, confirmed = false) {
    setUploadingCover(true);
    try {
      const crop = needsCrop(file);
      if (!confirmed) {
        const warning = crop
          ? (circle ? "" : sizeWarning(purpose, await getImageDimensions(file)))
          : await gifSizeWarning(file, purpose);
        if (warning) {
          setSmallCover({ file, warning });
          return;
        }
      }
      if (crop) startCrop({ file });
      else onCoverChange((await uploadImageBlob(file, file.name)).src, { sameImage: false });
    } catch (error: unknown) {
      onError(requestErrorMessage(error, "封面上傳失敗"));
    } finally {
      setUploadingCover(false);
    }
  }

  const size = compact ? "sm" as const : undefined;
  const hasActions = !compact || Boolean(coverImage);
  const picker = (
    <MediaPicker label={pickerLabel} purpose={purpose} disabled={busy} compact={compact}
      onSelect={onPick ?? (({ src }) => onCoverChange(src))} />
  );
  const controls = (
        <div ref={actionsRef} tabIndex={-1} className={`flex flex-wrap items-center ${compact ? "gap-2" : "gap-3"}`}>
          {canUpload && (
              <Button
                type="button"
                variant="secondary"
                size={size}
                disabled={busy}
                aria-label={compact && !uploadingCover ? `上傳圖片：${label}` : undefined}
                onClick={() => coverInputRef.current?.click()}
              >
                {uploadingCover ? "上傳中..." : compact ? "上傳圖片" : imageLabel ? `${coverImage ? "更換" : "上傳"}${imageLabel}` : "上傳封面"}
              </Button>
          )}
          {compact && picker}
          {canUpload && hasActions && (
              <Button
                type="button"
                variant="secondary"
                size={size}
                disabled={!uploadId || busy}
                aria-label={label && !loadingSource ? `重新裁切${compact ? "：" : ""}${label}` : undefined}
                aria-describedby={showRecropNote ? recropNoteId : undefined}
                onClick={(event) => uploadId && recrop(uploadId, event.currentTarget)}
              >
                {loadingSource ? "讀取原圖中..." : "重新裁切"}
              </Button>
          )}
          {hasActions && (
            <Button
              type="button"
              variant="ghost"
              size={size}
              disabled={!coverImage || busy}
              aria-label={compact ? `移除：${label}` : undefined}
              onClick={(event) => {
                // 移除後這顆按鈕停用或消失，焦點先交給同一列可用的按鈕，才不會掉到頁面開頭；
                // 沒有上傳權限時沒有其他按鈕，留在按鈕列本身
                const others = [...(actionsRef.current?.querySelectorAll("button") ?? [])];
                (others.find((button) => button !== event.currentTarget && !button.disabled) ?? actionsRef.current)?.focus();
                onCoverChange("");
              }}
            >
              {compact ? "移除" : `移除${imageLabel ?? "封面"}`}
            </Button>
          )}
          {!compact && picker}
          {actions}
          {canUpload && (
            <input
              aria-label={imageLabel}
              ref={coverInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileSelect}
            />
          )}
        </div>
  );
  const notes = (
    <>
        {showRecropNote && (
          <p id={recropNoteId} className="mt-2 text-xs text-base-300">只有媒體庫的圖片可以重新裁切；要調整這張圖，請重新上傳原圖。</p>
        )}
        {!circle && showPreview && coverImage && (
          <div className="mt-3 overflow-hidden rounded-2xl border border-line bg-base-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={coverImage} alt={`${label ?? "封面"}預覽`} className={`${previewHeight} w-full object-contain`} />
          </div>
        )}
    </>
  );

  return (
    <>
      {compact ? <div>{controls}{notes}</div> : (
        <Field label={imageLabel ?? "封面圖片（上傳後會存為 /api/files/<id>）"}>{controls}{notes}</Field>
      )}

      <ConfirmationDialog
        open={!!smallCover}
        title={confirmCrop ? "仍要繼續裁切嗎？" : "仍要上傳這張圖片嗎？"}
        description={smallCover?.warning ?? ""}
        confirmLabel={confirmCrop ? "繼續裁切" : "繼續上傳"}
        onCancel={() => setSmallCover(null)}
        onConfirm={() => {
          if (!smallCover) return;
          void processFile(smallCover.file, true);
          setSmallCover(null);
        }}
      />
      <ImageCropperModal
        file={cropTarget?.file ?? null}
        {...cropSettings(purpose)}
        error={cropError}
        onCancel={() => { setCropTarget(null); setCropError(null); }}
        onConfirm={async (image) => {
          if (!cropTarget) return;
          setCropUploading(true);
          setCropError(null);
          try {
            const { src } = await uploadCroppedImage(image, cropTarget);
            onCoverChange(src, { sameImage: !!cropTarget.uploadId });
            setCropTarget(null);
          } catch (error: unknown) {
            setCropError(requestErrorMessage(error, "封面上傳失敗"));
          } finally {
            setCropUploading(false);
          }
        }}
      />
    </>
  );
}
