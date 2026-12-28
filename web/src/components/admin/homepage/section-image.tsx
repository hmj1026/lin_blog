import { useState } from "react";
import { isSiteImage } from "@/lib/frontend/site-identity";
import type { PickedImage } from "../media-picker";
import { CoverUploader } from "../post-form/cover-uploader";

/** 首頁圖片可上傳、從媒體庫挑選或直接填入站內網址。 */
export function SectionImage({ name, value, square, onChange, onPick }: {
  name: string; value: string; square?: boolean; onPick: (image: PickedImage) => void;
  onChange: (url: string, change?: { sameImage: boolean }) => void;
}) {
  const [error, setError] = useState("");

  return (
    <div className="space-y-3">
      {/* 草稿可能由他人填入站外網址，開啟編輯畫面不可因此對外請求 */}
      <CoverUploader square={square} coverImage={value} onCoverChange={onChange} onError={setError} showPreview={isSiteImage(value)}
        pickerLabel={name + "圖片"} onPick={onPick} />
      <label>站內圖片網址<input aria-label={name + "圖片網址"} value={value} onChange={e => onChange(e.target.value)} /></label>
      {error && <p role="alert" className="text-danger">{error}</p>}
    </div>
  );
}
