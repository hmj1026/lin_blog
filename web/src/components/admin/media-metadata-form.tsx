"use client";

import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { ALT_TEXT_MAX_LENGTH, CAPTION_MAX_LENGTH } from "@/modules/media/presentation/media-filters";

export type MediaMetadata = { altText: string; caption: string };

/** 媒體庫詳情中的替代文字與說明；輸入值由呼叫端保存，收合詳情不會遺失。 */
export function MediaMetadataForm({ value, saving, onChange, onSave }: {
  value: MediaMetadata;
  saving: boolean;
  onChange: (value: MediaMetadata) => void;
  onSave: () => void;
}) {
  const hydrated = useHydrated();
  return (
    <form onSubmit={(event) => { event.preventDefault(); onSave(); }}>
      <fieldset disabled={!hydrated || saving} className="space-y-2">
        <label className="grid gap-1">
          替代文字
          <input className="admin-input w-full" maxLength={ALT_TEXT_MAX_LENGTH} value={value.altText}
            onChange={(event) => onChange({ ...value, altText: event.target.value })} />
        </label>
        <label className="grid gap-1">
          圖片說明
          <textarea className="admin-input w-full" rows={2} maxLength={CAPTION_MAX_LENGTH} value={value.caption}
            onChange={(event) => onChange({ ...value, caption: event.target.value })} />
        </label>
        <p>之後選用這張圖片時帶入；已使用的位置不會改變。</p>
        <Button type="submit" size="sm">{saving ? "儲存中…" : "儲存"}</Button>
      </fieldset>
    </form>
  );
}
