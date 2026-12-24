"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { isSiteImage } from "@/lib/frontend/site-identity";
import { ALT_TEXT_MAX_LENGTH } from "@/modules/media/presentation/media-filters";
import type { PickedImage } from "./media-picker";

/** 視覺編輯器插入媒體庫圖片前，讓編輯者改寫替代文字。 */
export function PickedImagePanel({ image, disabled, onInsert, onCancel }: {
  image: PickedImage;
  disabled?: boolean;
  onInsert: (image: PickedImage) => void;
  onCancel: () => void;
}) {
  const [alt, setAlt] = useState(image.alt);
  const insert = () => onInsert({ ...image, alt });

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-base-50 p-3 text-sm text-primary">
      {isSiteImage(image.src) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image.src} alt="" className="h-16 w-24 rounded-lg object-cover" />
      )}
      <label className="grid gap-1">
        替代文字
        <input type="text" className="admin-input" maxLength={ALT_TEXT_MAX_LENGTH} value={alt} autoFocus
          onChange={(event) => setAlt(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            if (!disabled) insert();
          }} />
      </label>
      <Button type="button" disabled={disabled} onClick={insert}>插入到內容</Button>
      <Button type="button" variant="ghost" onClick={onCancel}>不插入</Button>
    </div>
  );
}
