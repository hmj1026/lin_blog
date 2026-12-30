import * as cropper from "@zag-js/image-cropper";
import { normalizeProps, useMachine, type PropTypes } from "@zag-js/react";
import { useLayoutEffect, useEffectEvent, useId, useRef, useState, type TouchEvent, type RefObject } from "react";
import { centeredCrop, cropRatios, resizedCrop, type CropRatio, type CropRatioId, type Size } from "@/lib/media/crop-geometry";
import { PlainButton } from "@/components/ui/button";
import { CropSizeFields } from "./crop-size-fields";

const translations: cropper.IntlTranslations = {
  rootLabel: "圖片裁切工具",
  rootRoleDescription: "圖片裁切工具",
  previewLoading: "正在載入圖片",
  previewDescription: ({ zoom, crop }) => `縮放 ${zoom?.toFixed(2)} 倍，裁切框 ${crop.width}×${crop.height}`,
  selectionLabel: () => "裁切框",
  selectionRoleDescription: "二維滑桿",
  selectionInstructions: "按方向鍵移動裁切框，按住 Alt 加方向鍵調整大小，按加號或減號縮放。",
  selectionValueText: ({ x, y, width, height }) => `距左 ${x}、距上 ${y}，寬 ${width}、高 ${height} 像素`,
};

export function useCropStage(defaultRatio: CropRatioId) {
  const [selected, select] = useState<CropRatio>();
  const ratio = selected ?? cropRatios.find(item => item.id === defaultRatio)!;
  const [original, setOriginal] = useState<number>();
  const aspectRatio = ratio.id === "original" ? original : ratio.aspect;
  const service = useMachine(cropper.machine, {
    id: useId(), aspectRatio, translations, minZoom: 1, maxZoom: 5,
    // 極細長的圖在手機上只有十幾像素高，預設的 40 會讓固定比例失效。
    minWidth: 8, minHeight: 8,
  });
  const api = cropper.connect(service, normalizeProps);
  const { width, height } = api.viewportRect;
  const measured = !!original && !!api.naturalSize.width && width > 0 && height > 0;
  const [initialized, setInitialized] = useState(false);
  const ready = initialized && measured && api.crop.width > 0 && api.crop.height > 0;
  const reset = useEffectEvent(() => {
    api.setZoom(1);
    api.setCrop(centeredCrop(api.viewportRect, aspectRatio ?? width / height));
  });
  useLayoutEffect(() => {
    if (!measured) return;
    if (selected?.id !== "free") reset();
    // Zag 以微任務套用裁切框，等設定完成才允許輸出。
    queueMicrotask(() => setInitialized(true));
  }, [measured, selected]);
  const previousWidth = useRef(0);
  const rescaleOffset = useEffectEvent((scale: number) => {
    const { offset } = api;
    const panDelta = { x: offset.x * (scale - 1), y: offset.y * (scale - 1) };
    service.send({ type: "ZOOM", trigger: "touch", scale: 1, panDelta });
  });
  useLayoutEffect(() => {
    // Zag 1.50 在版面改變時只縮放裁切框，圖片位移要自行等比換算，否則會裁到圖外而變形。
    if (previousWidth.current && width) rescaleOffset(width / previousWidth.current);
    previousWidth.current = width;
  }, [width]);
  function onTouchStart(event: TouchEvent) {
    // Zag 1.50 只在閒置時監聽雙指起始事件，拖曳中要補送第二指。
    if (!(api.dragging || api.panning) || event.touches.length < 2) return;
    const touches = Array.from(event.touches, touch => ({ x: touch.clientX, y: touch.clientY }));
    service.send({ type: "PINCH_START", touches });
  }
  const resize = (change: Partial<Size>) =>
    api.setCrop(resizedCrop(api.crop, api.viewportRect, api.naturalSize, api.zoom, change, aspectRatio));
  return { api, ratio, original, setOriginal, ready, select, resize, onTouchStart };
}

type Stage = ReturnType<typeof useCropStage>;

function Handle({ api, position }: { api: cropper.Api<PropTypes>; position: cropper.HandlePosition }) {
  const props = api.getHandleProps({ position });
  const { crop, viewportRect } = api;
  const left = crop.x;
  const top = crop.y;
  const right = viewportRect.width - left - crop.width;
  const bottom = viewportRect.height - top - crop.height;
  // 將觸控區移回圖片內，圖示仍靠近實際裁切邊線。
  const x = position.includes("w") ? Math.max(0, 20 - left) : position.includes("e") ? Math.min(0, right - 20) : 0;
  const y = position.includes("n") ? Math.max(0, 20 - top) : position.includes("s") ? Math.min(0, bottom - 20) : 0;
  return (
    <div {...props} data-testid={`crop-handle-${position}`} className="grid place-items-center"
      style={{ ...props.style, width: 40, height: 40, transform: `translate(${x}px, ${y}px)` }}>
      <span className="size-3 rounded-full border border-primary bg-surface shadow"
        style={{ transform: `translate(${-x * 0.6}px, ${-y * 0.6}px)` }} />
    </div>
  );
}

type StageProps = {
  stage: Stage;
  url: string;
  image: RefObject<HTMLImageElement | null>;
  onError(): void;
};

export function CropStage({ stage, url, image, onError }: StageProps) {
  const { api, original, setOriginal } = stage;
  const viewport = api.getViewportProps();
  const props = api.getImageProps();
  return (
    <div {...api.getRootProps()} className="bg-base-50">
      <div {...viewport} data-testid="crop-stage" onTouchStart={stage.onTouchStart} className="mx-auto cursor-grab"
        style={{ ...viewport.style, aspectRatio: original, width: original ? `min(100%, ${50 * original}dvh)` : 0 }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- 裁切時需要原圖與原始像素尺寸 */}
        <img {...props} src={url} ref={image} alt="" className="absolute inset-0 h-full w-full"
          onError={onError} onLoad={event => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            if (!naturalWidth || !naturalHeight) return onError();
            setOriginal(naturalWidth / naturalHeight);
            props.onLoad?.(event);
          }} />
        <div {...api.getSelectionProps()} data-testid="crop-selection"
          className="cursor-move ring-1 ring-surface ring-inset shadow-[0_0_0_100vmax_rgb(0_0_0/55%)] focus-visible:outline-4 focus-visible:-outline-offset-4 focus-visible:outline-brand">
          <div {...api.getGridProps({ axis: "horizontal" })} className="border-y border-surface/70" />
          <div {...api.getGridProps({ axis: "vertical" })} className="border-x border-surface/70" />
          {cropper.handles.map(position => <Handle key={position} api={api} position={position} />)}
        </div>
      </div>
    </div>
  );
}

export function CropControls({ stage, source }: { stage: Stage; source?: Size }) {
  const { api, ratio, select } = stage;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {cropRatios.map(item => (
          <PlainButton key={item.id} type="button" aria-pressed={ratio.id === item.id}
            onClick={() => select({ ...item })}
            className={`rounded-xl border bg-surface px-3 py-2 text-sm font-semibold text-primary ${ratio.id === item.id
              ? "border-primary shadow-card" : "border-line hover:border-primary/40"}`}>
            {item.label}
          </PlainButton>
        ))}
      </div>
      {source && <CropSizeFields size={source} onChange={stage.resize} />}
      <label className="flex items-center gap-3">
        縮放
        <input aria-label="縮放" className="min-w-0 flex-1" type="range" min={1} max={5} step={0.01}
          value={api.zoom} onChange={event => api.setZoom(event.target.valueAsNumber)} />
        <span className="tabular-nums">{api.zoom.toFixed(2)}x</span>
      </label>
    </>
  );
}
