"use client";

import Cropper from "react-easy-crop";
import { useMemo, useState } from "react";
import { AdminDialog } from "@/components/admin/admin-dialog";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { Button, PlainButton } from "@/components/ui/button";

type Area = { x: number; y: number; width: number; height: number };

async function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("圖片讀取失敗"));
    img.src = src;
  });
  return img;
}

/** 縮得比裁切框還小時，框內會留白，但存檔只能裁到圖片範圍內，結果會與畫面不同。 */
const MIN_ZOOM = 1;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export async function cropImageToBlob(params: {
  imageSrc: string;
  cropAreaPixels: Area;
  outputWidth: number;
  outputHeight: number;
  mimeType?: string;
  quality?: number;
}) {
  const image = await loadImage(params.imageSrc);
  const canvas = document.createElement("canvas");
  canvas.width = params.outputWidth;
  canvas.height = params.outputHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 初始化失敗");

  const { x, y, width, height } = params.cropAreaPixels;

  ctx.drawImage(
    image,
    x,
    y,
    width,
    height,
    0,
    0,
    params.outputWidth,
    params.outputHeight
  );

  const mime = params.mimeType ?? "image/jpeg";
  const quality = params.quality ?? 0.92;
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), mime, quality)
  );
  if (!blob) throw new Error("圖片輸出失敗");
  return blob;
}

export function ImageCropperModal({
  open,
  imageUrl,
  initialAspect = 1200 / 630,
  error,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  imageUrl: string | null;
  initialAspect?: number;
  /** 上傳失敗原因；顯示在視窗內，避免被視窗蓋住。 */
  error?: string | null;
  onCancel: () => void;
  onConfirm: (result: { cropAreaPixels: Area; outputWidth: number; outputHeight: number; mimeType: string }) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [aspect, setAspect] = useState<number>(initialAspect);
  const [area, setArea] = useState<Area | null>(null);

  const preset = useMemo(
    () => [
      { label: "封面 1040×1040（1:1）", aspect: 1, w: 1040, h: 1040 },
      { label: "橫式 1200×630", aspect: 1200 / 630, w: 1200, h: 630 },
      { label: "16:9", aspect: 16 / 9, w: 1280, h: 720 },
      { label: "自由", aspect: 4 / 3, w: 1200, h: 900 },
    ],
    []
  );

  if (!open || !imageUrl) return null;

  const selected = preset.find((p) => Math.abs(p.aspect - aspect) < 0.0001) ?? preset[0];

  return (
    <AdminDialog
      open
      size="medium"
      title={initialAspect === 1 ? "裁切圖片" : "裁切封面"}
      dismissible={!uploading}
      onClose={onCancel}
      actions={
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={uploading}>
            取消
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={async () => {
              if (!area) return;
              setUploading(true);
              try {
                await onConfirm({
                  cropAreaPixels: area,
                  outputWidth: selected.w,
                  outputHeight: selected.h,
                  mimeType: "image/jpeg",
                });
              } finally {
                setUploading(false);
              }
            }}
            disabled={!area || uploading}
          >
            {uploading ? "上傳中…" : "套用並上傳"}
          </Button>
        </div>
      }
    >
      <div className="grid gap-4 overflow-auto p-4 lg:grid-cols-[1fr_320px]">
        {error ? <div className="lg:col-span-2"><AdminFeedback tone="error" message={error} /></div> : null}
        <div className="relative aspect-[16/10] overflow-hidden rounded-2xl border border-line bg-base-50">
          <Cropper
            image={imageUrl}
            crop={crop}
            zoom={zoom}
            aspect={aspect}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={(_cropped, croppedAreaPixels) => setArea(croppedAreaPixels as Area)}
          />
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl border border-line bg-base-50 p-4">
            <div className="text-sm font-semibold text-primary">比例</div>
            <div className="mt-3 grid gap-2">
              {preset.map((p) => (
                <PlainButton
                  key={p.label}
                  type="button"
                  className={`rounded-xl border px-3 py-2 text-left text-sm font-semibold transition ${
                    Math.abs(p.aspect - aspect) < 0.0001
                      ? "border-primary bg-surface text-primary shadow-card"
                      : "border-line bg-surface text-primary hover:border-primary/40"
                  }`}
                  onClick={() => setAspect(p.aspect)}
                >
                  {p.label}
                </PlainButton>
              ))}
            </div>
            <div className="mt-4 text-xs text-base-300">可縮放與拖曳裁切框，套用後仍可重新上傳微調。</div>
          </div>

          <div className="rounded-2xl border border-line bg-base-50 p-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold text-primary">縮放</div>
              <div className="text-xs text-base-300">{zoom.toFixed(2)}x</div>
            </div>
            <input
              type="range"
              min={MIN_ZOOM}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(e) => setZoom(clamp(Number(e.target.value), MIN_ZOOM, 3))}
              className="mt-3 w-full"
            />
          </div>
        </div>
      </div>
    </AdminDialog>
  );
}

