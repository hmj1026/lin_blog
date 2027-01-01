"use client";

import { useState } from "react";
import { AdminFeedback } from "./admin-feedback";
import { CoverUploader } from "./post-form/cover-uploader";

/** 圖片節點中由這個面板設定的屬性；null 代表不設定。 */
export type ImageSettings = {
  title?: string | null;
  "data-mobile-src"?: string | null;
  "data-mobile-width"?: number | null;
  "data-mobile-height"?: number | null;
};

/** 讀取圖片尺寸，供前台在載入前保留版面；讀不到時不記錄。 */
function readSize(src: string) {
  return new Promise<{ width: number; height: number } | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth && image.naturalHeight
      ? { width: image.naturalWidth, height: image.naturalHeight } : null);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** 視覺編輯器中目前選取圖片的手機版與圖說。 */
export function ImageSettingsPanel({ pos, src, caption, mobileSrc, onChange }: {
  /** 圖片在內文中的位置；與 src 一起指出要寫入哪一張。 */
  pos: number;
  src: string;
  caption: string;
  mobileSrc: string;
  /** 量尺寸期間改選其他圖片（即使網址相同）時，呼叫端不寫入。 */
  onChange: (target: { pos: number; src: string }, settings: ImageSettings) => void;
}) {
  const [error, setError] = useState<string | null>(null);

  async function changeMobile(next: string) {
    setError(null);
    const size = next ? await readSize(next) : null;
    onChange({ pos, src }, {
      "data-mobile-src": next || null,
      "data-mobile-width": size?.width ?? null,
      "data-mobile-height": size?.height ?? null,
    });
  }

  return (
    // 放在編輯區之後並固定在視窗下緣：長文中間的圖片也看得到面板，出現時不推動內文
    <div className="sticky bottom-4 z-10 max-h-[50vh] overflow-y-auto rounded-2xl border border-line bg-surface shadow-card">
      <fieldset className="space-y-3 p-3 text-sm text-primary">
        <legend className="sr-only">圖片設定</legend>
        <p aria-hidden="true" className="font-semibold">圖片設定</p>
        <label className="grid gap-1">
          圖說
          <input type="text" className="admin-input" value={caption}
            onChange={(event) => onChange({ pos, src }, { title: event.target.value || null })}
            // 避免 Enter 送出整份文章表單
            onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
        </label>
        <div className="space-y-2">
          <p className="font-semibold">手機版圖片</p>
          <p className="text-xs text-base-300">手機上改顯示這張圖；圖表建議用較高的比例並放大文字。沒有設定時沿用原圖。</p>
          <CoverUploader compact purpose="content" label="手機版圖片" coverImage={mobileSrc}
            onCoverChange={(next) => void changeMobile(next)} onError={setError} />
          {error && <AdminFeedback tone="error" message={error} />}
        </div>
      </fieldset>
    </div>
  );
}
