"use client";

import { useEffect, useRef, useState } from "react";
import { ConfirmationDialog } from "../confirmation-dialog";
import { Button } from "@/components/ui/button";
import { ImageCropperModal, cropImageToBlob } from "@/components/admin/image-cropper-modal";
import { Field } from "./field";
import { getImageDimensions } from "./utils";
import { MediaPicker, type PickedImage } from "../media-picker";
import { requestErrorMessage } from "@/lib/api-client";
import { useCanUpload } from "../upload-permission";

/** 文章封面的建議邊長；前台以 1:1 圖框顯示。 */
const COVER_SIZE = 1040;

type CoverUploaderProps = {
  /** 文章封面與首頁專用封面為 1:1：顯示建議尺寸，裁切預設正方形。 */
  square?: boolean;
  imageLabel?: string;
  coverImage: string;
  /** sameImage 只有重新裁切目前顯示的圖時為 true；呼叫端據此保留替代文字。 */
  onCoverChange: (url: string, change?: { sameImage: boolean }) => void;
  onError: (message: string) => void;
  /** 網址不可直接載入時設為 false：不顯示預覽圖，仍可移除。 */
  showPreview?: boolean;
  /** 媒體選擇器顯示的欄位名稱。 */
  pickerLabel?: string;
  /** 欄位另有替代文字時使用；未提供時只帶入網址。 */
  onPick?: (image: PickedImage) => void;
};

export function CoverUploader({
  square = false, imageLabel, coverImage, onCoverChange, onError, showPreview = true, pickerLabel = imageLabel ?? "封面", onPick,
}: CoverUploaderProps) {
  const canUpload = useCanUpload();
  const [minWidth, minHeight] = square ? [COVER_SIZE, COVER_SIZE] : [1200, 630];
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const uploadButtonRef = useRef<HTMLDivElement>(null);
  // 由選檔開啟的裁切流程結束後，焦點要回到上傳按鈕
  const fromFileRef = useRef(false);
  const [cropError, setCropError] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [selectedCoverFile, setSelectedCoverFile] = useState<File | null>(null);
  const [selectedCoverUrl, setSelectedCoverUrl] = useState<string | null>(null);
  const [cropUploading, setCropUploading] = useState(false);
  // 本次上傳的原始檔與得到的網址；欄位換成別的圖後就不能再以它重新裁切
  const [origin, setOrigin] = useState<{ file: File; url: string } | null>(null);
  const recropFile = origin && origin.url === coverImage ? origin.file : null;

  function cleanupSelectedCoverUrl() {
    if (selectedCoverUrl) URL.revokeObjectURL(selectedCoverUrl);
  }

  async function uploadCoverBlob(blob: Blob) {
    const form = new FormData();
    form.append("file", new File([blob], "cover.jpg", { type: blob.type || "image/jpeg" }));
    const res = await fetch("/api/uploads", { method: "POST", body: form });
    const json = (await res.json()) as { success: boolean; data?: { src: string }; message?: string };
    if (!res.ok || !json.success || !json.data?.src) {
      throw new Error(json.message || "封面上傳失敗");
    }
    const sameImage = recropFile !== null && recropFile === selectedCoverFile;
    if (selectedCoverFile) setOrigin({ file: selectedCoverFile, url: json.data.src });
    onCoverChange(json.data.src, { sameImage });
  }

  const [smallCover, setSmallCover] = useState<{ file: File; width: number; height: number } | null>(null);

  useEffect(() => {
    if (!fromFileRef.current || uploadingCover || cropUploading || cropOpen || smallCover) return;
    fromFileRef.current = false;
    // 讀檔時按鈕停用，瀏覽器焦點已落到 body，視窗無法自行還原
    if (document.activeElement === document.body) uploadButtonRef.current?.querySelector("button")?.focus();
  }, [uploadingCover, cropUploading, cropOpen, smallCover]);

  function startCrop(file: File) {
    setCropError(null);
    const url = URL.createObjectURL(file);
    cleanupSelectedCoverUrl();
    setSelectedCoverFile(file);
    setSelectedCoverUrl(url);
    setCropOpen(true);
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    fromFileRef.current = true;
    setUploadingCover(true);
    try {
      const { width, height } = await getImageDimensions(file);
      const tooSmall = width < minWidth || height < minHeight;
      if (!imageLabel && tooSmall) {
        setSmallCover({ file, width, height });
        return;
      }
      startCrop(file);
    } catch (error: unknown) {
      onError(requestErrorMessage(error, "封面上傳失敗"));
    } finally {
      setUploadingCover(false);
      e.target.value = "";
    }
  }

  return (
    <>
      <Field label={imageLabel ?? "封面圖片（上傳後會存為 /api/files/<id>）"}>
        <div ref={uploadButtonRef} className="flex flex-wrap items-center gap-3">
          {canUpload && (
            <>
              <Button
                type="button"
                variant="secondary"
                disabled={uploadingCover || cropUploading}
                onClick={() => coverInputRef.current?.click()}
              >
                {uploadingCover ? "上傳中..." : imageLabel ? `${coverImage ? "更換" : "上傳"}${imageLabel}` : "上傳封面"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={!recropFile || cropUploading}
                onClick={() => recropFile && startCrop(recropFile)}
              >
                重新裁切
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            disabled={!coverImage || uploadingCover}
            onClick={() => onCoverChange("")}
          >
            移除{imageLabel ?? "封面"}
          </Button>
          <MediaPicker label={pickerLabel} disabled={uploadingCover || cropUploading}
            onSelect={onPick ?? (({ src }) => onCoverChange(src))} />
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
        {square && <p className="mt-2 text-xs text-base-300">建議尺寸 {COVER_SIZE}×{COVER_SIZE}（1:1），其他比例在首頁會被裁切。</p>}
        {!imageLabel && showPreview && coverImage && (
          <div className="mt-3 overflow-hidden rounded-2xl border border-line bg-base-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={coverImage} alt="封面預覽" className={`h-48 w-full ${square ? "object-contain" : "object-cover"}`} />
          </div>
        )}
      </Field>

      <ConfirmationDialog
        open={!!smallCover}
        title="仍要繼續裁切嗎？"
        description={`封面建議尺寸至少 ${minWidth}×${minHeight}。你選的圖片：${smallCover?.width}×${smallCover?.height}`}
        confirmLabel="繼續裁切"
        onCancel={() => setSmallCover(null)}
        onConfirm={() => {
          if (smallCover) startCrop(smallCover.file);
          setSmallCover(null);
        }}
      />
      <ImageCropperModal
        initialAspect={square || imageLabel ? 1 : undefined}
        open={cropOpen}
        imageUrl={selectedCoverUrl}
        error={cropError}
        onCancel={() => { setCropOpen(false); setCropError(null); }}
        onConfirm={async ({ cropAreaPixels, outputWidth, outputHeight, mimeType }) => {
          if (!selectedCoverUrl) return;
          setCropUploading(true);
          setCropError(null);
          try {
            const blob = await cropImageToBlob({
              imageSrc: selectedCoverUrl,
              cropAreaPixels,
              outputWidth,
              outputHeight,
              mimeType,
            });
            await uploadCoverBlob(blob);
            setCropOpen(false);
            cleanupSelectedCoverUrl();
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
