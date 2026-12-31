"use client";

import { useEffect, useRef, useState } from "react";
import { AdminDialog } from "@/components/admin/admin-dialog";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { Button } from "@/components/ui/button";
import { exportCrop } from "@/lib/media/crop-output";
import { outputSize, sourceRect, type CropRatioId } from "@/lib/media/crop-geometry";
import { CropControls, CropStage, useCropStage } from "./crop-stage";
import { CropPreview, type CropFrame } from "./crop-preview";
import { recommendedSize, sizeWarning, type ImagePurpose } from "@/lib/media/image-purposes";

type Props = {
  file: File | null;
  purpose?: ImagePurpose;
  defaultRatio: CropRatioId;
  frame: CropFrame;
  error?: string | null;
  onCancel(): void;
  onConfirm(image: Blob): Promise<void> | void;
  /** 提供時可略過裁切，直接上傳原檔。 */
  onSkip?(): Promise<void> | void;
};

export function ImageCropperModal({ file, ...props }: Props) {
  return file ? <CropFile file={file} {...props} /> : null;
}

function CropFile({ file, ...props }: Props & { file: File }) {
  const [resource, setResource] = useState<{ file: File; url: string }>();
  useEffect(() => {
    // StrictMode 會先清理再掛載，只發布仍有效的網址。
    let active = true;
    const url = URL.createObjectURL(file);
    queueMicrotask(() => {
      if (active) setResource({ file, url });
    });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [file]);
  if (resource?.file !== file) return null;
  return <CropDialog key={resource.url} {...props} {...resource} />;
}

type DialogProps = Props & { file: File; url: string };

function useCropDialog({ defaultRatio, file, error, onConfirm, onSkip }: DialogProps) {
  const stage = useCropStage(defaultRatio);
  const image = useRef<HTMLImageElement>(null);
  const [busy, setBusy] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  const [failed, setFailed] = useState(false);
  const { crop, viewportRect, naturalSize, zoom, offset } = stage.api;
  const source = stage.ready ? sourceRect(crop, viewportRect, naturalSize, zoom, offset) : null;
  const result = source && { source, size: outputSize(source, stage.ratio), natural: naturalSize };
  const message = unreadable ? "無法讀取這張圖片，請換一張。" : failed ? "圖片處理失敗，請重試。" : error;

  const confirm = async () => {
    if (!image.current || !result || busy || unreadable) return;
    setBusy(true);
    setFailed(false);
    try {
      await onConfirm(await exportCrop(image.current, result.source, result.size, file.type));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const skip = onSkip && (async () => {
    setBusy(true);
    try {
      await onSkip();
    } finally {
      setBusy(false);
    }
  });
  return { stage, image, busy, message, result, confirm, skip, unreadable, onError: () => setUnreadable(true) };
}

function CropDialog(props: DialogProps) {
  const { url, frame, onCancel } = props;
  const { stage, image, busy, message, result, confirm, skip, unreadable, onError } = useCropDialog(props);
  return (
    <AdminDialog open size="medium" title="裁切圖片" dismissible={!busy} onClose={onCancel}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={busy}>取消</Button>
          {skip && <Button type="button" size="sm" variant="secondary" onClick={skip} disabled={busy}>不裁切，直接上傳</Button>}
          <Button type="button" size="sm" onClick={confirm} disabled={!result || busy || unreadable}>
            {busy ? "上傳中…" : "套用並上傳"}
          </Button>
        </div>
      }>
      <div className="min-w-0 space-y-3 overflow-auto p-4 text-sm">
        {message && <AdminFeedback tone="error" message={message} />}
        {/* 桌機並排，拖曳時仍看得到預覽；手機的預覽緊接在圖片下方 */}
        {!unreadable && <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
          <div inert={busy}><CropStage stage={stage} image={image} url={url} onError={onError} /></div>
          <div className="min-w-0 space-y-3">
            {props.purpose && <p aria-live="polite">
              {(result && sizeWarning(props.purpose, result.size)) || recommendedSize(props.purpose)}
            </p>}
            {result && <CropPreview {...result} url={url} frame={frame} />}
            <div inert={busy} className="space-y-3"><CropControls stage={stage} source={result?.source} /></div>
            <p>拖曳框內移動裁切框，拖曳框外移動圖片；放大後可拖曳圖片。</p>
            <p>寬高以原圖像素計算。套用後前台使用框內的畫面，原圖會保留，之後可重新裁切。</p>
          </div>
        </div>}
      </div>
    </AdminDialog>
  );
}
