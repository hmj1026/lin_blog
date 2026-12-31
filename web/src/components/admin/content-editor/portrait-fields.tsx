import { Button } from "@/components/ui/button";
import { isSiteImage } from "@/lib/frontend/site-identity";
import { ABOUT_INTRO_LIMITS } from "@/modules/site-settings/client";
import { MediaPicker } from "../media-picker";
import { Field } from "../post-form/field";
import { useCanUpload } from "../upload-permission";

type Portrait = { portrait: string; portraitAlt: string };

/** 固定頁面的人物圖片與替代文字。 */
export function PortraitFields({ altId, value, altMissing, onChange }: {
  altId: string;
  value: Portrait;
  /** 發布時發現有圖片卻沒有替代文字。 */
  altMissing: boolean;
  onChange: (value: Partial<Portrait>) => void;
}) {
  const canUpload = useCanUpload();
  const { portrait, portraitAlt } = value;
  return (
    <>
      <Field label="人物圖片">
        {isSiteImage(portrait) && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={portrait} alt="人物圖片預覽" className="max-h-48 max-w-full justify-self-start rounded-lg" />
        )}
        <div className="flex flex-wrap items-center gap-2">
          <MediaPicker purpose="content" label="人物圖片" onSelect={({ src, alt }) => onChange({ portrait: src, portraitAlt: alt })} />
          {portrait && (
            <Button type="button" variant="secondary" aria-label="移除人物圖片" onClick={() => onChange({ portrait: "", portraitAlt: "" })}>
              移除
            </Button>
          )}
          {!canUpload && !portrait && <span className="text-sm text-base-300">選擇圖片需要媒體庫權限。</span>}
        </div>
      </Field>
      <Field label="人物圖片替代文字" htmlFor={altId} errorId={`${altId}-error`}
        error={altMissing ? "已選擇人物圖片，請填寫替代文字後再發布" : undefined}>
        <input id={altId} className="w-full admin-input" value={portraitAlt} maxLength={ABOUT_INTRO_LIMITS.aboutPortraitAlt}
          placeholder="描述圖片內容，供看不到圖片的人了解"
          aria-invalid={altMissing || undefined} aria-describedby={altMissing ? `${altId}-error` : undefined}
          onChange={(event) => onChange({ portraitAlt: event.target.value })} />
      </Field>
    </>
  );
}
