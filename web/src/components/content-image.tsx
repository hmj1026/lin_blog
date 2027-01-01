"use client";

import Image from "next/image";
import { useEffect, useEffectEvent, useRef } from "react";
import { isSiteImage } from "@/lib/frontend/site-identity";
import { isUploadSrc, MOBILE_IMAGE_MEDIA, uploadSrcSet, type MobileImage } from "@/lib/media/image-widths";

type Props = {
  src: string;
  alt: string;
  /** 圖片在各種螢幕上的顯示寬度，瀏覽器據此選擇檔案。 */
  sizes: string;
  className?: string;
  /** 640px 以下改用的圖片。 */
  mobile?: MobileImage;
  /** 首屏圖片：優先載入。其餘接近畫面時才載入。 */
  priority?: boolean;
  onLoad?: (image: HTMLImageElement) => void;
  onError?: () => void;
} & ({ fill: true; width?: never; height?: never } | { fill?: false; width: number; height: number });

/** 前台圖片：上傳的圖片由 `/api/files/<id>?w=` 提供多種尺寸，其他來源沿用 Next.js 的圖片處理。 */
export function ContentImage({ mobile, ...props }: Props) {
  if (!mobile) return <SingleImage {...props} />;
  return (
    <picture>
      <source media={MOBILE_IMAGE_MEDIA} sizes={props.sizes} srcSet={uploadSrcSet(mobile.src)} width={mobile.width} height={mobile.height} />
      <SingleImage {...props} />
    </picture>
  );
}

function SingleImage(props: Props) {
  const { src, alt, sizes, className, priority = false, onLoad, onError } = props;
  if (isUploadSrc(src)) return <UploadedImage {...props} />;
  const size = props.fill ? { fill: true } : { width: props.width, height: props.height };
  return (
    <Image src={src} alt={alt} sizes={sizes} className={className} preload={priority} {...size}
      // 未列入設定的站外圖片與帶參數的檔案網址直接載入。
      unoptimized={!isSiteImage(src)}
      onLoad={onLoad && ((event) => onLoad(event.currentTarget))} onError={onError} />
  );
}

function UploadedImage({ src, alt, sizes, className = "", priority, fill, width, height, onLoad, onError }: Props) {
  const image = useRef<HTMLImageElement>(null);
  // 圖片可能在 React 接手前就載入完成或失敗，補發一次通知
  const settle = useEffectEvent(() => {
    const node = image.current;
    if (!node?.complete) return;
    if (node.naturalWidth) onLoad?.(node);
    else if (onError) node.src = src;
  });
  useEffect(() => { settle(); }, [src]);

  return (
    // loading 與 sizes 須在 src 之前，瀏覽器才不會先下載原圖
    // eslint-disable-next-line @next/next/no-img-element -- 尺寸由 /api/files 提供，不經 Next.js 的圖片處理
    <img ref={image} alt={alt} loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : undefined} decoding="async"
      width={width} height={height} className={fill ? `absolute inset-0 size-full ${className}` : className}
      sizes={sizes} srcSet={uploadSrcSet(src)} src={src}
      onLoad={onLoad && ((event) => onLoad(event.currentTarget))} onError={onError} />
  );
}
